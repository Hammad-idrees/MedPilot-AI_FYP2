"""Phase 3 additions: calibration, intervals, imputation, NHANES labels, external validation and the response contract."""
import importlib.util
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
from sklearn.base import clone
from sklearn.impute import IterativeImputer
from sklearn.linear_model import LogisticRegression

from risk_engine.calibration import Calibrator, choose_calibrator, cross_fitted, fit_sigmoid
from risk_engine.imputation import donor_range, make_imputer
from risk_engine.metrics import (
    bootstrap_ci,
    calibration_intercept,
    calibration_slope,
    logit,
    max_bin_gap,
    reportable,
    sigmoid,
    summarise,
)
from risk_engine.nhanes import LEAKY_FOR, NHANES_FILE, egfr_ckd_epi_2021, labelled, load_nhanes
from risk_engine.schema import CROSSCHECK_SPECS, MODEL_SPECS
from risk_engine.uncertainty import fit_bootstrap_models, interval
from risk_engine.validation import _report

RNG = np.random.default_rng(42)


def synthetic(n=6000, scale=1.0, shift=0.0):
    """Predictions p with outcomes drawn from sigmoid(scale * logit(p) + shift): scale 1 and shift 0 is perfect calibration."""
    p = RNG.uniform(0.03, 0.97, n)
    y = (RNG.uniform(size=n) < sigmoid(scale * logit(p) + shift)).astype(int)
    return y, p


class TestMetrics:
    def test_perfectly_calibrated_predictions_have_slope_one_and_intercept_zero(self):
        y, p = synthetic()
        assert calibration_slope(y, p) == pytest.approx(1.0, abs=0.08)
        assert calibration_intercept(y, p) == pytest.approx(0.0, abs=0.08)
        assert max_bin_gap(y, p) < 0.04

    def test_overconfident_predictions_have_slope_below_one(self):
        y, p = synthetic(scale=0.5)
        assert calibration_slope(y, p) == pytest.approx(0.5, abs=0.07)

    def test_predictions_that_are_too_low_have_a_positive_intercept(self):
        y, p = synthetic(shift=1.0)
        assert calibration_intercept(y, p) == pytest.approx(1.0, abs=0.1)
        assert max_bin_gap(y, p) > 0.1

    def test_intercept_stays_finite_when_predictions_are_extreme(self):
        y = np.array([1, 0] * 50)
        assert abs(calibration_intercept(y, np.full(100, 1e-9))) <= 20

    def test_summary_has_every_reported_field(self):
        y, p = synthetic(n=500)
        assert set(summarise(y, p)) == {"n", "events", "auc", "brier", "calibrationSlope", "calibrationIntercept", "maxBinGap"}

    def test_bootstrap_interval_contains_the_estimate(self):
        y, p = synthetic(n=800)
        low, high = bootstrap_ci(y, p, repeats=100)["auc"]
        assert low < summarise(y, p)["auc"] < high

    def test_too_few_events_are_not_reportable(self):
        assert not reportable(np.array([1] * 49 + [0] * 500))
        assert not reportable(np.array([1] * 500 + [0] * 49))
        assert reportable(np.array([1] * 50 + [0] * 50))
        assert _report(np.array([1] * 10 + [0] * 500), np.full(510, 0.1), False)["status"] == "not reported"


class TestCalibration:
    def test_identity_calibrator_changes_nothing(self):
        assert Calibrator().apply([0.2, 0.7]).tolist() == [0.2, 0.7]

    def test_sigmoid_recovers_a_known_distortion(self):
        y, p = synthetic(n=8000, scale=0.6, shift=0.4)
        fitted = fit_sigmoid(p, y)
        assert fitted.slope == pytest.approx(0.6, abs=0.06)
        assert fitted.intercept == pytest.approx(0.4, abs=0.08)

    def test_cross_fitted_calibration_repairs_a_distorted_model(self):
        y, p = synthetic(n=3000, scale=0.5, shift=0.6)
        repaired = cross_fitted(p, y)
        assert abs(calibration_intercept(y, repaired)) < 0.1
        assert calibration_slope(y, repaired) == pytest.approx(1.0, abs=0.12)

    def test_calibration_is_not_applied_when_the_model_is_already_calibrated(self):
        y, p = synthetic(n=3000)
        assert choose_calibrator(p, y)[0].method == "none"

    def test_calibration_is_applied_when_it_clearly_helps(self):
        y, p = synthetic(n=3000, scale=0.5, shift=0.8)
        chosen, comparison = choose_calibrator(p, y)
        assert chosen.method == "sigmoid"
        assert comparison["brierCrossFittedSigmoid"] < comparison["brierUncalibrated"]


class TestInterval:
    def _simulate(self, n_train, repeats, x0=1.0):
        truth = lambda x: sigmoid(0.4 + 1.1 * x)  # noqa: E731
        covered, widths = 0, []
        for _ in range(repeats):
            x = RNG.normal(size=(n_train, 1))
            y = (RNG.uniform(size=n_train) < truth(x[:, 0])).astype(int)
            models = fit_bootstrap_models(LogisticRegression(), x, y, count=40, seed=int(RNG.integers(1e6)))
            probabilities = np.array([m.predict_proba([[x0]])[0, 1] for m in models])
            point = LogisticRegression().fit(x, y).predict_proba([[x0]])[0, 1]
            band = interval(probabilities, point, 0.8)
            covered += band["low"] <= truth(x0) <= band["high"]
            widths.append(band["high"] - band["low"])
        return covered / repeats, float(np.mean(widths))

    def test_nominal_80_percent_interval_covers_the_true_risk_about_80_percent_of_the_time(self):
        coverage, _ = self._simulate(300, 120)
        assert 0.68 <= coverage <= 0.92

    def test_interval_is_wider_with_less_training_data(self):
        _, small = self._simulate(60, 25)
        _, large = self._simulate(600, 25)
        assert small > large

    def test_interval_always_contains_the_point_estimate(self):
        band = interval(np.array([0.2, 0.25, 0.3]), 0.9, 0.8)
        assert band["low"] <= 0.9 <= band["high"] and band["level"] == 0.8

    def test_bootstrap_resamples_always_contain_both_classes(self):
        y = np.array([1] + [0] * 30)
        for model in fit_bootstrap_models(LogisticRegression(), RNG.normal(size=(31, 1)), y, count=10):
            assert len(model.classes_) == 2


class TestImputation:
    def test_pipelines_start_with_a_regression_imputer_and_add_no_indicator_columns(self, engine):
        for model in engine.models.values():
            assert isinstance(model.pipeline[0], IterativeImputer)
            assert model.pipeline[0].transform(pd.DataFrame([model.reference], columns=model.features)).shape[1] == len(model.features)

    def test_a_missing_value_is_estimated_from_the_other_inputs_not_from_the_test_data(self):
        """Fitted on rows where b = 2a, a missing b is estimated as 2a, whatever else is scored alongside it."""
        a = RNG.uniform(10, 90, 300)
        train = pd.DataFrame({"age": a, "bmi": a / 4 + 10})
        imputer = make_imputer(["age", "bmi"]).fit(train)
        row = pd.DataFrame({"age": [60.0], "bmi": [np.nan]})
        alone = imputer.transform(row)[0, 1]
        other = pd.concat([row, pd.DataFrame({"age": [20.0, 80.0], "bmi": [70.0, 11.0]})])
        assert imputer.transform(other)[0, 1] == pytest.approx(alone)
        assert alone == pytest.approx(25.0, abs=1.0)

    def test_imputation_stays_inside_clinical_limits(self):
        train = pd.DataFrame({"age": RNG.uniform(20, 80, 200), "bmi": RNG.uniform(15, 40, 200)})
        estimate = make_imputer(["age", "bmi"]).fit(train).transform(pd.DataFrame({"age": [500.0], "bmi": [np.nan]}))
        assert 10 <= estimate[0, 1] <= 80

    def test_missing_inputs_are_listed_with_an_estimate_and_a_score_range(self, engine):
        result = engine.assess({"age": 50, "sex": "FEMALE", "glucose": 150, "diastolicBp": 80})["results"][0]
        assert result["condition"] == "diabetes" and result["status"] == "ok"
        assert [item["feature"] for item in result["imputedInputs"]] == ["bmi"]
        estimate = result["imputedInputs"][0]["estimate"]
        assert 10 <= estimate <= 80 and estimate != pytest.approx(engine.models["diabetes"].reference["bmi"], abs=1e-6)
        spread = result["imputationRange"]
        assert 0 <= spread["low"] <= spread["high"] <= 1 and spread["donors"] >= 10

    def test_no_range_is_returned_when_nothing_was_estimated(self, engine):
        result = engine.assess({"age": 50, "glucose": 150, "diastolicBp": 80, "bmi": 30})["results"][0]
        assert result["imputedInputs"] == [] and result["imputationRange"] is None

    def test_donor_range_widens_when_the_missing_input_matters(self, engine):
        model = engine.models["diabetes"]
        wide = donor_range(model._score, model.training_rows, pd.DataFrame([{"glucose": np.nan, "diastolicBp": 72.0, "bmi": 30.0, "age": 45.0}]))
        narrow = donor_range(model._score, model.training_rows, pd.DataFrame([{"glucose": 100.0, "diastolicBp": np.nan, "bmi": 30.0, "age": 45.0}]))
        assert wide["high"] - wide["low"] > narrow["high"] - narrow["low"]

    def test_donor_range_is_not_returned_without_enough_donors(self):
        training = pd.DataFrame({"a": [1.0, 2.0, 3.0], "b": [np.nan, 1.0, 2.0]})
        assert donor_range(lambda frame: np.zeros(len(frame)), training, pd.DataFrame([{"a": 1.0, "b": np.nan}])) is None


class TestResponseContract:
    OLD_RESULT_FIELDS = {"condition", "label", "model", "status", "probability", "prevalence", "drivers", "imputed", "applicabilityNotes", "outOfRange"}
    OLD_MODEL_FIELDS = {"type", "trainedOn", "rows", "cvAuc", "trainedAt", "caveat", "driversComparedWith"}

    def test_old_fields_are_still_present_and_unchanged_in_meaning(self, engine):
        patient = {"age": 58, "sex": "MALE", "bmi": 33, "systolicBp": 150, "diastolicBp": 95, "glucose": 165, "totalCholesterol": 260, "creatinine": 1.9, "hemoglobin": 10.5, "urea": 60, "exerciseAngina": 1}
        assessment = engine.assess(patient)
        assert {"modelVersion", "ignoredFields", "results"} <= set(assessment)
        assert [r["condition"] for r in assessment["results"]] == ["diabetes", "heart", "kidney"]
        for result in assessment["results"]:
            assert self.OLD_RESULT_FIELDS <= set(result)
            assert self.OLD_MODEL_FIELDS <= set(result["model"])
            assert isinstance(result["imputed"], list) and all(isinstance(label, str) for label in result["imputed"])

    def test_every_score_has_a_valid_interval_that_contains_it(self, engine):
        for result in engine.assess({"age": 58, "sex": "MALE", "bmi": 33, "systolicBp": 150, "diastolicBp": 95, "glucose": 165, "totalCholesterol": 260, "creatinine": 1.9, "hemoglobin": 10.5, "urea": 60, "exerciseAngina": 1})["results"]:
            band = result["probabilityInterval"]
            assert band["level"] == 0.8 and 0 <= band["low"] <= result["probability"] <= band["high"] <= 1

    def test_insufficient_data_still_has_no_probability_and_no_interval(self, engine):
        result = engine.assess({"age": 50})["results"][0]
        assert result["status"] == "insufficient_data" and "probability" not in result and "probabilityInterval" not in result

    def test_cross_check_is_attached_beside_the_main_score_and_is_labelled(self, engine):
        result = engine.assess({"age": 52, "sex": "FEMALE", "bmi": 31, "systolicBp": 135, "diastolicBp": 85, "glucose": 130})["results"][0]
        check = result["crossCheck"]
        assert check["status"] == "ok" and "no glucose" in check["label"]
        assert check["probabilityInterval"]["low"] <= check["probability"] <= check["probabilityInterval"]["high"]
        assert result["probability"] != check["probability"]

    def test_cross_check_gives_a_score_without_glucose_while_the_main_model_does_not(self, engine):
        result = engine.assess({"age": 52, "sex": "FEMALE", "bmi": 31, "systolicBp": 135, "diastolicBp": 85})["results"][0]
        assert result["status"] == "insufficient_data" and result["crossCheck"]["status"] == "ok"

    def test_cards_keep_old_keys_and_add_reliability_and_provenance(self, cards):
        for card in cards.values():
            assert {"cross_validation", "nested_auc", "calibration", "caveat", "meaning", "selected_model"} <= set(card)
            assert {"before", "after", "calibrator"} <= set(card["reliability"])
            for stage in ("before", "after"):
                assert {"auc", "brier", "calibrationSlope", "calibrationIntercept", "maxBinGap"} <= set(card["reliability"][stage])
            assert card["externalValidation"] and card["externalValidationSummary"]
            assert card["crossCheck"]["provenance"]["source"].startswith("CDC")

    def test_calibration_is_not_made_worse_by_the_calibrator(self, cards):
        for card in cards.values():
            assert card["reliability"]["after"]["brier"] <= card["reliability"]["before"]["brier"] + 5e-4

    def test_card_text_does_not_claim_pakistani_validation(self, cards):
        text = str(cards).lower()
        assert "validated in pakistan" not in text and "validated on pakistani" not in text


class TestNhanes:
    def test_loads_adults_only_with_a_usable_asian_subgroup(self):
        frame = load_nhanes()
        assert frame["age"].min() >= 18 and len(frame) > 20000
        assert frame["asian"].sum() > 2000
        assert "SEQN" not in frame.columns
        assert (frame["weight"] > 0).all()  # WTMEC2YR / 4: the survey weight (used by the weighted fit, prevalence check and design bootstrap)

    def test_committed_table_blanks_glucose_outside_the_fasting_subsample(self):
        """About 710 of the 10,433 adults with LBXGLU were not fasting; none of them may keep a fasting glucose."""
        raw = pd.read_csv(NHANES_FILE)
        assert raw["fastingGlucose"].notna().sum() < 10000
        assert raw["fastingGlucose"].notna().sum() > 9000

    def test_ckd_epi_2021_matches_hand_computed_values(self):
        value = egfr_ckd_epi_2021(pd.Series([1.0, 1.2]), pd.Series([50, 60]), pd.Series([0, 1]))
        assert value.iloc[0] == pytest.approx(68.6, abs=0.3)  # woman 50, creatinine 1.0: 142 * (1/0.7)^-1.2 * 0.9938^50 * 1.012
        assert value.iloc[1] == pytest.approx(69.2, abs=0.5)  # man 60, creatinine 1.2

    def test_diabetes_label_follows_the_definition(self):
        frame = pd.DataFrame(
            {
                "diabetesDx": [1, 0, 0, 0, 0, 0],
                "hba1c": [5.0, 6.5, 6.4, np.nan, np.nan, 5.0],
                "fastingGlucose": [np.nan, np.nan, 126.0, 99.0, np.nan, 90.0],
            }
        )
        _, label = labelled("diabetes", frame.assign(age=40, male=0, asian=0))
        assert label.tolist() == [1, 1, 1, 0, 0]  # the row with no test at all (index 4) is unlabelled, not negative

    @staticmethod
    def _derived(rows: dict) -> pd.DataFrame:
        """Runs the real fetch_nhanes.derive on a tiny synthetic merged frame (no downloads, no raw files)."""
        spec = importlib.util.spec_from_file_location("fetch_nhanes", Path(__file__).resolve().parent.parent / "training" / "fetch_nhanes.py")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        n = len(rows["SEQN"])
        base = {
            "cycle": "2017-2018", "RIAGENDR": 1.0, "RIDAGEYR": 50.0, "RIDRETH3": 3.0, "WTMEC2YR": 40000.0, "SDMVPSU": 2.0, "SDMVSTRA": 135.0, "BMXBMI": 27.0,
            "systolicBp": 120.0, "diastolicBp": 80.0, "LBXTC": 190.0, "LBDHDD": 50.0, "LBXGH": 5.2, "LBXSGL": 100.0,
            "LBXSCR": 0.9, "LBXSBU": 14.0, "LBXSNASI": 140.0, "LBXSKSI": 4.0, "LBXHGB": 14.0, "URDACT": 5.0,
            "DIQ010": 2.0, "MCQ160C": 2.0, "MCQ160D": 2.0, "MCQ160E": 2.0,
        }
        frame = pd.DataFrame({key: [value] * n for key, value in base.items()}).assign(**{k: v for k, v in rows.items()})
        return module.derive(frame)

    def test_non_fasting_glucose_never_labels_a_participant_diabetic(self):
        derived = self._derived(
            {
                "SEQN": [1, 2, 3, 4, 5],
                "LBXGLU": [140.0, 140.0, 140.0, 140.0, 100.0],
                # fasting subsample, non-fasting (0 and the SAS ~5e-79 style missing already masked to NaN), no lab result
                "WTSAF2YR": [60000.0, 0.0, np.nan, np.nan, 60000.0],
            }
        )
        assert derived["fastingGlucose"].isna().tolist() == [False, True, True, True, False]
        _, label = labelled("diabetes", derived)
        assert label.tolist() == [1, 0, 0, 0, 0]  # only the fasting 140 is diabetic; the non-fasting 140 has HbA1c 5.2 and no diagnosis

    def test_non_fasting_glucose_is_not_a_test_for_the_negative_label_either(self):
        """With no HbA1c and no fasting result a participant is unlabelled, not 'tested negative'."""
        derived = self._derived({"SEQN": [1], "LBXGLU": [90.0], "WTSAF2YR": [0.0], "LBXGH": [np.nan]})
        labelled_rows, label = labelled("diabetes", derived)
        assert labelled_rows.empty and label.empty

    def test_survey_weight_is_the_four_cycle_average_of_the_examination_weight(self):
        derived = self._derived({"SEQN": [1], "LBXGLU": [90.0], "WTSAF2YR": [1.0], "WTMEC2YR": [40000.0]})
        assert derived["weight"].iloc[0] == pytest.approx(10000.0)

    def test_survey_design_columns_are_carried_and_the_fasting_weight_is_blank_outside_the_subsample(self):
        derived = self._derived({"SEQN": [1, 2, 3], "LBXGLU": [90.0] * 3, "WTSAF2YR": [80000.0, 0.0, np.nan], "SDMVPSU": [1.0, 2.0, 2.0], "SDMVSTRA": [101.0, 101.0, 102.0]})
        assert derived["psu"].tolist() == [1, 2, 2] and derived["stratum"].tolist() == [101, 101, 102]
        assert derived["fastingWeight"].iloc[0] == pytest.approx(20000.0)  # WTSAF2YR / 4
        assert derived["fastingWeight"].isna().tolist() == [False, True, True]

    def test_albuminuria_label_ignores_creatinine(self):
        frame = pd.DataFrame({"acr": [10.0, 30.0, np.nan], "creatinine": [5.0, 0.5, 1.0], "age": 50, "male": 1})
        assert labelled("kidney_albuminuria", frame)[1].tolist() == [0, 1]

    @pytest.mark.parametrize("key", list(CROSSCHECK_SPECS))
    def test_no_predictor_defines_its_own_label(self, key):
        spec = CROSSCHECK_SPECS[key]
        assert not set(spec["features"]) & set(LEAKY_FOR[spec["nhanes_label"]])
        assert set(spec["features"]) <= set(load_nhanes().columns)

    def test_cross_check_models_do_not_use_hypertension_or_the_labels_inputs(self):
        for spec in CROSSCHECK_SPECS.values():
            assert not {"creatinine", "hba1c", "toldHypertension", "bpMedication", "fastingGlucose"} & set(spec["features"])
        assert "glucose" not in CROSSCHECK_SPECS["diabetes_nhanes"]["features"]

    def test_cross_check_conditions_map_to_existing_conditions(self):
        assert {spec["condition"] for spec in CROSSCHECK_SPECS.values()} == set(MODEL_SPECS)


class TestValidationReport:
    def test_every_model_has_external_tests_with_the_required_metrics(self, cards):
        for card in cards.values():
            for test in card["externalValidation"]:
                everyone = test["subsets"]["all adults"]["model"]
                assert everyone["status"] == "reported"
                assert {"auc", "brier", "calibrationSlope", "calibrationIntercept"} <= set(everyone["ci95"])

    def test_diabetes_is_reported_by_sex_and_ethnicity_with_sizes(self, cards):
        subsets = cards["diabetes"]["externalValidation"][0]["subsets"]
        assert {"women", "men", "non-Hispanic Asian", "other ethnicity", "non-Hispanic Asian women"} <= set(subsets)
        for entry in subsets.values():
            assert entry["model"]["n"] > 0 and "events" in entry["model"]

    def test_the_circular_kidney_label_is_flagged(self, cards):
        tests = {t["test"]: t for t in cards["kidney"]["externalValidation"]}
        assert any("CIRCULAR" in note for note in next(t for name, t in tests.items() if "circular" in name)["notes"])

    def test_summaries_say_when_the_model_is_not_better_than_a_simple_score(self, cards):
        lines = [item["result"] for item in cards["heart"]["externalValidationSummary"]]
        assert any("baseline" in line for line in lines)
