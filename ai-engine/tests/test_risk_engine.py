import math

import numpy as np
import pandas as pd
import pytest

from risk_engine.predict import RiskModel
from risk_engine.schema import MODEL_SPECS, to_model_features, validate_features
from risk_engine.training import RAW_DIR, load_condition

RAW_KIDNEY = RAW_DIR / "kidney.csv"

FULL_PATIENT = {
    "age": 58, "sex": "MALE", "bmi": 33, "systolicBp": 150, "diastolicBp": 95, "glucose": 165,
    "totalCholesterol": 260, "creatinine": 1.9, "hemoglobin": 10.5, "urea": 60, "sodium": 138,
    "potassium": 4.6, "exerciseAngina": 1,
}


def result_for(engine, condition, features):
    assessment = engine.assess(features)
    return next(r for r in assessment["results"] if r["condition"] == condition)


class TestSchema:
    def test_accepts_valid_values_and_drops_blanks(self):
        clean, problems, ignored = validate_features({"age": 50, "glucose": None, "sex": "", "bmi": 27.5})
        assert clean == {"age": 50.0, "bmi": 27.5}
        assert problems == [] and ignored == []

    @pytest.mark.parametrize("field,value", [("age", 12), ("age", 130), ("glucose", 5), ("creatinine", 99), ("bmi", -3), ("systolicBp", 400)])
    def test_rejects_values_outside_clinical_limits(self, field, value):
        _, problems, _ = validate_features({field: value})
        assert len(problems) == 1

    @pytest.mark.parametrize("value", ["55", True, float("nan"), float("inf"), [1], {"a": 1}])
    def test_rejects_non_numbers(self, value):
        _, problems, _ = validate_features({"age": value})
        assert problems == ["Age must be a number"]

    def test_rejects_unknown_choices(self):
        _, problems, _ = validate_features({"sex": "UNKNOWN", "exerciseAngina": 9, "age": 3})
        assert len(problems) == 3

    def test_unknown_fields_are_reported_not_used(self):
        clean, _, ignored = validate_features({"age": 40, "favouriteColour": "blue"})
        assert "favouriteColour" not in clean and ignored == ["favouriteColour"]

    def test_derived_features(self):
        assert to_model_features({"sex": "MALE"})["male"] == 1.0
        assert to_model_features({"sex": "FEMALE"})["male"] == 0.0
        assert "highFastingGlucose" not in to_model_features({"glucose": 121.0})
        assert "male" not in to_model_features({"age": 40.0})


class TestTrainingData:
    @pytest.mark.parametrize("condition", list(MODEL_SPECS))
    def test_datasets_are_clean_adult_and_binary(self, condition):
        features, target = load_condition(condition)
        assert list(features.columns) == MODEL_SPECS[condition]["features"]
        assert set(target.unique()) == {0, 1}
        assert features["age"].min() >= 18
        assert len(features) == len(target) > 200

    def test_pima_zero_placeholders_and_implausible_values_become_missing(self):
        features, _ = load_condition("diabetes")
        for name, limit in [("glucose", 30), ("diastolicBp", 30), ("bmi", 10)]:
            assert features[name].dropna().min() >= limit, name
            assert features[name].isna().any(), name  # the zeros really were turned into missing values

    def test_kidney_implausible_values_are_nulled_and_labels_normalised(self):
        features, target = load_condition("kidney")
        assert features["sodium"].max() <= 180 and features["potassium"].max() <= 9 and features["creatinine"].max() <= 20
        assert "hypertension" not in features.columns and "diabetes" not in features.columns
        # The raw file has "ckd", "notckd" and two rows whose label carries a stray tab; all must be classified.
        raw = pd.read_csv(RAW_KIDNEY)
        label = raw["classification"].astype(str).str.lower().str.replace(r"[^a-z]", "", regex=True)
        adults = raw["age"].isna() | (raw["age"] >= 18)
        assert label.str.startswith("ckd").sum() == 250  # 248 plain plus the two with a stray tab
        assert target.sum() == label[adults].str.startswith("ckd").sum()
        assert len(target) == adults.sum()


class TestModelQuality:
    @pytest.mark.parametrize("condition,floor", [("diabetes", 0.78), ("heart", 0.74), ("kidney", 0.95)])
    def test_cross_validated_auc_meets_floor(self, cards, condition, floor):
        assert cards[condition]["nested_auc"] >= floor

    def test_model_cards_are_honest_about_limits(self, cards):
        for card in cards.values():
            assert card["caveat"] and "not a forecast" in card["meaning"]
            assert card["selected_model"] in ("logistic_regression", "gradient_boosting")
            assert card["calibration"]

    def test_training_is_deterministic(self):
        from risk_engine.training import train_condition

        first = train_condition("heart")["card"]
        second = train_condition("heart")["card"]
        assert first["cross_validation"] == second["cross_validation"]
        assert first["nested_auc"] == second["nested_auc"]
        assert first["reliability"] == second["reliability"]


class TestPredictions:
    def test_explainer_is_built_on_a_model_with_categorical_splits_switched_off(self, model_dir):
        """Every input is numeric after preprocessing. Newer xgboost releases default `enable_categorical` to True, and
        shap >= 0.52 then refuses to explain the model (the service answered 500 to every request in the container)."""
        import joblib

        artifact = joblib.load(model_dir / "diabetes.joblib")
        artifact["pipeline"].named_steps["model"].set_params(enable_categorical=True)
        RiskModel(artifact)
        assert artifact["pipeline"].named_steps["model"].get_params()["enable_categorical"] is False

    def test_full_patient_gets_every_score(self, engine):
        results = engine.assess(FULL_PATIENT)["results"]
        assert [r["status"] for r in results] == ["ok", "ok", "ok"]
        assert all(0 <= r["probability"] <= 1 for r in results)

    def test_healthy_patient_scores_low_for_diabetes(self, engine):
        healthy = result_for(engine, "diabetes", {"age": 28, "sex": "FEMALE", "bmi": 22, "glucose": 85, "diastolicBp": 68})
        assert healthy["probability"] < 0.15

    def test_raising_a_risk_factor_raises_the_score(self, engine):
        base = {"age": 50, "sex": "MALE", "bmi": 28, "diastolicBp": 80, "glucose": 90, "creatinine": 0.9, "hemoglobin": 14, "urea": 25}
        low_glucose = result_for(engine, "diabetes", base)["probability"]
        high_glucose = result_for(engine, "diabetes", {**base, "glucose": 200})["probability"]
        assert high_glucose > low_glucose + 0.2

        low_creat = result_for(engine, "kidney", base)["probability"]
        high_creat = result_for(engine, "kidney", {**base, "creatinine": 4.5, "hemoglobin": 9})["probability"]
        assert high_creat > low_creat + 0.3

    def test_heart_score_rises_with_age(self, engine):
        inputs = {"sex": "MALE", "systolicBp": 130, "totalCholesterol": 220, "glucose": 100}
        young = result_for(engine, "heart", {**inputs, "age": 35})["probability"]
        old = result_for(engine, "heart", {**inputs, "age": 70})["probability"]
        assert old > young

    def test_abnormal_values_raise_the_score_relative_to_a_healthy_reference(self, engine):
        """Regression: creatinine 1.9 used to show as 'lowers' because it sits below the training average."""
        result = result_for(engine, "kidney", {"age": 59, "diastolicBp": 96, "glucose": 148, "creatinine": 1.9, "urea": 55, "hemoglobin": 11})
        creatinine = next(d for d in result["drivers"] + [{"label": "Creatinine", "direction": "missing"}] if d["label"] == "Creatinine")
        assert creatinine["direction"] == "increases"
        assert {d["label"]: d["direction"] for d in result["drivers"]}.get("Haemoglobin") == "increases"

    def test_a_healthy_profile_is_not_told_it_raises_risk(self, engine):
        healthy = {"age": 35, "diastolicBp": 70, "glucose": 90, "creatinine": 0.8, "urea": 22, "hemoglobin": 15, "sodium": 140, "potassium": 4.2}
        result = result_for(engine, "kidney", healthy)
        assert result["probability"] < 0.1
        assert sum(d["contribution"] for d in result["drivers"] if d["direction"] == "increases") < 1.0

    def test_diabetes_score_never_falls_when_a_risk_factor_rises(self, engine):
        """The diabetes model is monotone, so no sweep of one input may lower the score."""
        base = {"age": 45, "bmi": 28, "diastolicBp": 75, "glucose": 100}
        sweeps = {"glucose": range(70, 200, 10), "bmi": range(18, 45, 3), "age": range(20, 80, 6), "diastolicBp": range(55, 115, 6)}
        for field, values in sweeps.items():
            scores = [result_for(engine, "diabetes", {**base, field: value})["probability"] for value in values]
            assert scores == sorted(scores), f"{field} sweep is not non-decreasing: {scores}"

    def test_high_blood_pressure_is_never_reported_as_lowering_diabetes_risk(self, engine):
        result = result_for(engine, "diabetes", {"age": 59, "bmi": 30, "diastolicBp": 100, "glucose": 148})
        by_label = {d["label"]: d["direction"] for d in result["drivers"]}
        assert by_label.get("Diastolic BP", "increases") == "increases"

    def test_heart_model_excludes_misleading_inputs_and_says_why(self, engine, cards):
        assert "chestPainType" not in cards["heart"]["features"] and "highFastingGlucose" not in cards["heart"]["features"]
        assert set(cards["heart"]["excluded_features"]) == {"chestPainType", "fastingBloodSugar"}
        assert all(reason for reason in cards["heart"]["excluded_features"].values())

    def test_raising_exercise_angina_raises_the_heart_score(self, engine):
        base = {"age": 55, "sex": "MALE", "systolicBp": 130, "totalCholesterol": 220}
        without = result_for(engine, "heart", {**base, "exerciseAngina": 0})["probability"]
        with_angina = result_for(engine, "heart", {**base, "exerciseAngina": 1})["probability"]
        assert with_angina > without

    def test_model_info_says_what_drivers_are_compared_with(self, engine):
        info = result_for(engine, "diabetes", {"age": 50, "glucose": 140, "bmi": 30})["model"]
        assert "without this condition" in info["driversComparedWith"]

    def test_drivers_are_sorted_bounded_and_skip_imputed_inputs(self, engine):
        result = result_for(engine, "kidney", {"age": 60, "diastolicBp": 90, "glucose": 140, "creatinine": 2.5, "hemoglobin": 10})
        assert result["status"] == "ok"
        drivers = result["drivers"]
        assert 0 < len(drivers) <= 5
        magnitudes = [abs(d["contribution"]) for d in drivers]
        assert magnitudes == sorted(magnitudes, reverse=True)
        assert {"Blood urea", "Sodium", "Potassium"} <= set(result["imputed"])
        assert not {d["label"] for d in drivers} & set(result["imputed"])
        assert all(d["direction"] in ("increases", "decreases") for d in drivers)

    @pytest.mark.parametrize("condition", list(MODEL_SPECS))
    def test_explanations_add_up_to_the_score(self, engine, condition):
        """Baseline + contributions must reproduce the probability, or the explanation is wrong."""
        model = engine.models[condition]
        features, _ = load_condition(condition)
        for _, row in features.sample(25, random_state=1).iterrows():
            frame = pd.DataFrame([row.to_dict()], columns=model.features)
            baseline, contributions = model._contributions(frame)
            reconstructed = 1 / (1 + math.exp(-(baseline + contributions.sum())))
            assert reconstructed == pytest.approx(model.pipeline.predict_proba(frame)[0, 1], abs=1e-4)


class TestSparseInputs:
    """Regression: kidney once scored 75% from creatinine 1.2 alone, using invisible imputed values."""

    def test_one_lab_is_not_enough_for_a_kidney_score(self, engine):
        result = result_for(engine, "kidney", {"age": 50, "creatinine": 1.2})
        assert result["status"] == "insufficient_data"
        assert "measurements" in result["message"]

    def test_age_does_not_count_as_a_measurement(self, engine):
        assert result_for(engine, "kidney", {"age": 50, "creatinine": 1.2, "glucose": 90})["status"] == "insufficient_data"
        assert result_for(engine, "kidney", {"age": 50, "creatinine": 1.2, "glucose": 90, "diastolicBp": 75, "hemoglobin": 14})["status"] == "ok"

    def test_a_healthy_profile_with_few_labs_is_not_scored_high(self, engine):
        healthy = {"age": 40, "creatinine": 0.9, "glucose": 88, "diastolicBp": 72, "hemoglobin": 14.5}
        assert result_for(engine, "kidney", healthy)["probability"] < 0.15

    def test_hypertension_and_diabetes_are_not_model_inputs(self, engine, cards):
        assert "hypertension" not in cards["kidney"]["features"] and "diabetes" not in cards["kidney"]["features"]
        assert set(cards["kidney"]["excluded_features"]) == {"hypertension", "diabetes"}

    @pytest.mark.parametrize("condition", list(MODEL_SPECS))
    def test_a_missing_input_contributes_little(self, engine, condition):
        """The reference patient (what drivers are compared with) contributes nothing to a linear model's explanation.

        For logistic regression that is exact; for the boosted model the contributions of the reference patient
        are small but not zero, because they are measured against the average of the background rows.
        Missing inputs are no longer replaced by this reference: they are estimated and listed (see test_risk_upgrade).
        """
        model = engine.models[condition]
        frame = pd.DataFrame([model.reference], columns=model.features)
        _, contributions = model._contributions(frame)
        limit = 1e-6 if model.model_type == "logistic_regression" else 0.6
        assert np.abs(contributions).max() < limit

    def test_listed_imputed_inputs_really_were_not_supplied(self, engine):
        result = result_for(engine, "kidney", {"age": 55, "creatinine": 2.0, "glucose": 120, "diastolicBp": 85, "hemoglobin": 11})
        assert set(result["imputed"]) == {"Blood urea", "Sodium", "Potassium"}


class TestExplanationDetails:
    def test_male_sex_appears_as_a_risk_factor_for_heart_disease(self, engine):
        inputs = {"age": 58, "systolicBp": 140, "totalCholesterol": 240, "exerciseAngina": 1}
        male = result_for(engine, "heart", {**inputs, "sex": "MALE"})
        female = result_for(engine, "heart", {**inputs, "sex": "FEMALE"})
        assert any(d["label"] == "Male sex" and d["direction"] == "increases" for d in male["drivers"])
        assert any(d["label"] == "Male sex" and d["direction"] == "decreases" for d in female["drivers"])
        assert male["probability"] > female["probability"]

    def test_yes_no_references_are_shares_not_the_majority_value(self, engine):
        assert 0 < engine.models["heart"].reference["male"] < 1

    def test_people_outside_the_diabetes_training_population_are_warned(self, engine):
        man = result_for(engine, "diabetes", {"age": 45, "sex": "MALE", "glucose": 130, "bmi": 30})
        young = result_for(engine, "diabetes", {"age": 19, "sex": "FEMALE", "glucose": 130, "bmi": 30})
        typical = result_for(engine, "diabetes", {"age": 45, "sex": "FEMALE", "glucose": 130, "bmi": 30})
        assert any("only on women" in note for note in man["applicabilityNotes"])
        assert any("21 and over" in note for note in young["applicabilityNotes"])
        assert typical["applicabilityNotes"] == []

    def test_reported_accuracy_is_the_nested_estimate(self, engine, cards):
        for condition, card in cards.items():
            info = result_for(engine, condition, FULL_PATIENT)["model"]
            assert info["cvAuc"] == card["nested_auc"]
            assert card["nested_auc"] <= card["cross_validation"][card["selected_model"]]["auc"] + 0.02

    def test_predictions_are_identical_when_called_from_many_threads(self, engine):
        from concurrent.futures import ThreadPoolExecutor

        expected = engine.assess(FULL_PATIENT)
        with ThreadPoolExecutor(max_workers=8) as pool:
            outcomes = list(pool.map(lambda _: engine.assess(FULL_PATIENT), range(40)))
        assert all(outcome == expected for outcome in outcomes)


class TestMissingData:
    def test_required_input_missing_gives_insufficient_data(self, engine):
        result = result_for(engine, "diabetes", {"age": 50, "bmi": 30, "diastolicBp": 80})
        assert result["status"] == "insufficient_data" and "Glucose" in result["message"]
        assert "probability" not in result

    def test_too_few_inputs_gives_insufficient_data(self, engine):
        assert result_for(engine, "heart", {"age": 50, "sex": "MALE"})["status"] == "insufficient_data"

    def test_empty_request_scores_nothing(self, engine):
        assessment = engine.assess({})
        assert {r["status"] for r in assessment["results"]} == {"insufficient_data"}

    def test_imputed_inputs_are_reported(self, engine):
        result = result_for(engine, "diabetes", {"age": 50, "glucose": 140, "bmi": 30})
        assert result["status"] == "ok" and result["imputed"] == ["Diastolic BP"]

    def test_other_sex_is_treated_as_unknown(self, engine):
        with pytest.raises(ValueError):
            engine.assess({"sex": "OTHER"})

    def test_out_of_training_range_is_flagged(self, engine):
        result = result_for(engine, "heart", {"age": 60, "sex": "MALE", "systolicBp": 250, "totalCholesterol": 240, "glucose": 100})
        assert any(item["feature"] == "Systolic BP" for item in result["outOfRange"])

    def test_huge_integers_are_rejected_not_crashed_on(self):
        _, problems, _ = validate_features({"age": 10**400})
        assert problems == ["Age must be a number"]

    def test_invalid_values_raise(self, engine):
        with pytest.raises(ValueError, match="Age"):
            engine.assess({"age": 5})

    def test_version_reflects_training_date(self, engine):
        assert engine.version == sorted({m.card["trained_on"] for m in engine.models.values()})[-1]
