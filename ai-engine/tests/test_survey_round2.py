"""Limitations round 2: design-based bootstrap, age standardisation, weighted fitting, prevalence check and report wiring."""
import numpy as np
import pandas as pd
import pytest

from risk_engine.metrics import bootstrap_ci, calibration_intercept, replicate_ci, summarise_weighted, weighted_reliability_table
from risk_engine.nhanes import NHANES_FILE
from risk_engine.prevalence import PUBLISHED, prevalence_table
from risk_engine.report import build_report
from risk_engine.survey import (
    STANDARD_WEIGHTS,
    STANDARD_WEIGHTS_18_PLUS,
    SurveyDesign,
    age_standardised,
    prevalence_with_design_interval,
)
from risk_engine.validation import SurveyContext, _report
from risk_engine.weighted import decide, fit_weighted, normalised_weights, oof_predictions
from risk_engine.candidates import build_candidate


def clustered_frame(strata=40, psus_per_stratum=2, rows_per_psu=60, psu_sd=1.2, seed=0, cluster_effect=True):
    """Synthetic stratified-cluster sample; with `cluster_effect` the outcome rate differs between PSUs."""
    rng = np.random.default_rng(seed)
    records = []
    for stratum in range(strata):
        for psu in range(1, psus_per_stratum + 1):
            shift = rng.normal(0, psu_sd) if cluster_effect else 0.0
            probability = 1 / (1 + np.exp(-(-1.0 + shift)))
            outcomes = (rng.uniform(size=rows_per_psu) < probability).astype(int)
            records += [{"cycle": "2013-2014", "stratum": 100 + stratum, "psu": psu, "y": int(o)} for o in outcomes]
    return pd.DataFrame(records)


class TestSurveyDesign:
    def test_unique_strata_and_psus_include_the_cycle(self):
        frame = pd.DataFrame(
            {
                "cycle": ["2011-2012"] * 4 + ["2013-2014"] * 4,
                "stratum": [90, 90, 90, 90] * 2,
                "psu": [1, 1, 2, 2] * 2,
            }
        )
        design = SurveyDesign.from_frame(frame)
        assert len(design.strata) == 2  # (cycle, stratum): the same stratum number in two cycles is two strata
        assert design.psu_count == 4
        assert sorted(len(psus) for psus in design.strata) == [2, 2]

    @pytest.mark.parametrize("method", ["simple", "rao_wu"])
    def test_resampling_stays_inside_strata(self, method):
        frame = clustered_frame(strata=12, psus_per_stratum=3, rows_per_psu=5)
        design = SurveyDesign.from_frame(frame)
        stratum_of_row = pd.factorize(frame["stratum"])[0]
        for row in design.replicate_weights(50, seed=3, method=method):
            for stratum in range(12):
                members = stratum_of_row == stratum
                psu_counts = {}
                for psu_code, value in zip(design.psu_of_row[members], row[members]):
                    psu_counts[psu_code] = value  # every row of a PSU carries the PSU's count
                # the PSUs of a stratum are drawn only from that stratum, so their counts always add up to the stratum's PSU count
                assert sum(psu_counts.values()) == pytest.approx(3.0)

    def test_every_row_of_a_psu_gets_the_same_multiplier(self):
        frame = clustered_frame(strata=5, psus_per_stratum=2, rows_per_psu=7)
        design = SurveyDesign.from_frame(frame)
        row = design.replicate_weights(1, seed=1)[0]
        for psu in range(design.psu_count):
            assert len(set(row[design.psu_of_row == psu])) == 1

    def test_a_single_psu_stratum_is_left_alone(self):
        frame = pd.DataFrame({"cycle": "2013-2014", "stratum": [1, 1, 2, 2, 3], "psu": [1, 2, 1, 2, 1]})
        design = SurveyDesign.from_frame(frame)
        for row in design.replicate_weights(30, seed=2):
            assert row[4] == 1.0

    def test_unknown_method_is_refused(self):
        with pytest.raises(ValueError):
            SurveyDesign.from_frame(clustered_frame(2, 2, 2)).replicate_weights(1, method="jackknife")

    def test_rao_wu_is_wider_than_the_simple_method_with_two_psus(self):
        """For 2 PSUs per stratum the simple method has half the true variance of a mean; Rao-Wu removes that."""
        frame = clustered_frame(strata=60, psus_per_stratum=2, rows_per_psu=40, seed=4)
        design = SurveyDesign.from_frame(frame)
        y = frame["y"].to_numpy(dtype=float)

        def spread(method):
            reps = design.replicate_weights(400, seed=5, method=method)
            return np.std([(y * r).sum() / r.sum() for r in reps])

        ratio = spread("simple") ** 2 / spread("rao_wu") ** 2
        assert 0.35 < ratio < 0.7  # about one half


class TestDesignBootstrapIntervals:
    def _intervals(self, frame, repeats=200):
        design = SurveyDesign.from_frame(frame)
        y = frame["y"].to_numpy()
        p = np.full(len(y), 0.27)  # a constant prediction: only the calibration intercept carries information
        naive = bootstrap_ci(y, p, repeats=repeats)["calibrationIntercept"]
        reported = replicate_ci(y, p, design.replicate_weights(repeats, seed=9, method="rao_wu"))["calibrationIntercept"]
        return naive[1] - naive[0], reported[1] - reported[0]

    def test_cluster_bootstrap_is_wider_than_naive_when_outcomes_are_cluster_correlated(self):
        naive, design = self._intervals(clustered_frame(cluster_effect=True))
        assert design > 1.5 * naive

    def test_without_clustering_the_two_widths_are_similar(self):
        naive, design = self._intervals(clustered_frame(cluster_effect=False, seed=7))
        assert 0.6 < design / naive < 1.5

    def test_report_keeps_both_intervals_and_the_design_one_is_wider(self):
        frame = clustered_frame(cluster_effect=True, seed=3)
        frame["weight"] = 1.0
        y = frame["y"].to_numpy()
        # a model that ranks by a noisy copy of the outcome so that AUROC is defined, with the right overall rate
        rng = np.random.default_rng(1)
        p = np.clip(0.2 + 0.3 * y + rng.normal(0, 0.15, len(y)), 0.02, 0.98)
        survey = SurveyContext.from_frame(frame)
        result = _report(y, p, with_bins=False, survey=survey, extras=True)
        assert result["status"] == "reported"
        naive, design = result["ci95Naive"]["calibrationIntercept"], result["ci95"]["calibrationIntercept"]
        assert design[1] - design[0] > 1.5 * (naive[1] - naive[0])
        assert {"auc", "brier", "calibrationSlope", "calibrationIntercept"} <= set(result["ci95Simple"])
        assert "weighted" in result and result["ciMethod"].startswith("design bootstrap, Rao-Wu")

    def test_refusal_rule_counts_unweighted_events(self):
        """49 events are refused however large their survey weights are."""
        y = np.array([1] * 49 + [0] * 500)
        frame = pd.DataFrame({"cycle": "2013-2014", "stratum": np.arange(len(y)) % 20, "psu": np.arange(len(y)) % 2 + 1, "weight": np.where(y == 1, 5000.0, 1.0)})
        result = _report(y, np.full(len(y), 0.1), False, SurveyContext.from_frame(frame), extras=True)
        assert result["status"] == "not reported"
        assert "unweighted" in result["reason"]

    def test_weighted_summary_matches_replicated_rows(self):
        rng = np.random.default_rng(0)
        y = rng.integers(0, 2, 300)
        p = np.clip(rng.uniform(size=300), 0.05, 0.95)
        w = rng.integers(1, 5, 300).astype(float)
        expanded_y, expanded_p = np.repeat(y, w.astype(int)), np.repeat(p, w.astype(int))
        weighted = summarise_weighted(y, p, w)
        assert weighted["calibrationIntercept"] == pytest.approx(calibration_intercept(expanded_y, expanded_p), abs=1e-3)
        assert weighted["prevalence"] == pytest.approx(expanded_y.mean(), abs=1e-4)
        assert weighted["meanPredicted"] == pytest.approx(expanded_p.mean(), abs=1e-4)

    def test_weighted_reliability_bins_hold_equal_weight(self):
        y = np.array([0, 1] * 50)
        p = np.linspace(0.01, 0.99, 100)
        w = np.where(np.arange(100) < 50, 1.0, 3.0)
        bins = weighted_reliability_table(y, p, w, bins=5)
        assert len(bins) == 5 and bins[0]["n"] > bins[-1]["n"]  # low weight rows need more of them to fill a bin


class TestAgeStandardisation:
    def test_standard_weights_are_the_nchs_ones(self):
        assert sum(STANDARD_WEIGHTS) == pytest.approx(1.0, abs=1e-6)
        assert sum(STANDARD_WEIGHTS_18_PLUS) == pytest.approx(1.0, abs=1e-6)
        # 20-39 / 40-59 / 60+ from 77,670 / 72,816 / 45,364 thousand (NCHS Statistical Notes 20, table 1)
        assert STANDARD_WEIGHTS[0] == pytest.approx(77670 / 195850, abs=1e-6)
        assert STANDARD_WEIGHTS[2] == pytest.approx(45364 / 195850, abs=1e-6)
        # the 18-and-over variant adds the 8,001 thousand aged 18-19 to the first group
        assert STANDARD_WEIGHTS_18_PLUS[0] == pytest.approx((77670 + 8001) / (195850 + 8001), abs=1e-6)

    def test_known_synthetic_case_with_survey_weights(self):
        # group 20-39: weighted prevalence (1*1 + 0*3) / 4 = 0.25 ; group 40-59: 0.5 ; group 60+: 1.0 ; under 20 ignored
        age = np.array([25, 30, 45, 50, 70, 80, 15])
        indicator = np.array([1, 0, 1, 0, 1, 1, 1])
        weights = np.array([1, 3, 2, 2, 1, 5, 100])
        expected = STANDARD_WEIGHTS[0] * 0.25 + STANDARD_WEIGHTS[1] * 0.5 + STANDARD_WEIGHTS[2] * 1.0
        assert age_standardised(indicator, age, weights) == pytest.approx(expected)

    def test_standardising_differs_from_the_crude_rate_when_the_age_mix_differs(self):
        age = np.array([30] * 10 + [70] * 90)  # a sample that is far too old
        indicator = np.array([0] * 10 + [1] * 90)
        weights = np.ones(100)
        crude = indicator.mean()
        standardised = age_standardised(indicator, age, weights, standard=(0.5, 0.5), lower=(20, 60))
        assert crude == pytest.approx(0.9) and standardised == pytest.approx(0.5)

    def test_empty_age_group_cannot_be_standardised(self):
        assert np.isnan(age_standardised(np.array([1, 0]), np.array([25, 45]), np.array([1.0, 1.0])))

    def test_missing_indicator_rows_are_skipped(self):
        age = np.array([25, 25, 45, 70])
        indicator = np.array([1.0, np.nan, 0.0, 1.0])
        assert age_standardised(indicator, age, np.ones(4)) == pytest.approx(STANDARD_WEIGHTS[0] * 1 + STANDARD_WEIGHTS[1] * 0 + STANDARD_WEIGHTS[2] * 1)

    def test_design_interval_contains_the_estimate(self):
        frame = clustered_frame(strata=20, psus_per_stratum=2, rows_per_psu=30, seed=2)
        frame["age"] = np.tile([25, 45, 65], len(frame) // 3 + 1)[: len(frame)]
        result = prevalence_with_design_interval(frame, frame["y"].to_numpy(dtype=float), np.ones(len(frame)), repeats=100)
        assert result["low"] <= result["estimate"] <= result["high"]


class TestWeightedFit:
    @staticmethod
    def _population():
        """The sample over-represents old people (70%), who have a high prevalence; survey weights give the young six times the weight."""
        rng = np.random.default_rng(3)
        n = 4000
        old = rng.uniform(size=n) < 0.7  # 70% of the sample is old
        age = np.where(old, rng.normal(70, 4, n), rng.normal(35, 4, n))
        bmi = rng.normal(27, 4, n)
        y = (rng.uniform(size=n) < np.where(old, 0.4, 0.05)).astype(int)
        weights = np.where(old, 1.0, 6.0)  # weighted, old people are about 28% of the population
        return pd.DataFrame({"age": age, "bmi": bmi}), pd.Series(y), weights

    def test_weights_are_normalised_to_mean_one_and_must_be_positive(self):
        assert normalised_weights([2.0, 4.0, 6.0]).mean() == pytest.approx(1.0)
        assert normalised_weights([2.0, 4.0, 6.0]).tolist() == pytest.approx([0.5, 1.0, 1.5])
        for bad in ([1.0, 0.0], [1.0, -1.0], [1.0, np.nan]):
            with pytest.raises(ValueError):
                normalised_weights(bad)

    def test_a_weighted_fit_follows_the_weighted_prevalence_not_the_sample_prevalence(self):
        x, y, w = self._population()
        spec = {"features": ["age", "bmi"]}
        pipeline = build_candidate(spec, "logistic_regression")
        unweighted = pipeline.fit(x, y).predict_proba(x)[:, 1].mean()
        weighted = fit_weighted(pipeline, x, y, w).predict_proba(x)[:, 1]
        weighted_prevalence = np.average(y, weights=w)
        assert abs(np.average(weighted, weights=w) - weighted_prevalence) < 0.01
        assert abs(unweighted - y.mean()) < 0.01
        assert abs(weighted_prevalence - y.mean()) > 0.05  # the two bases genuinely differ here

    def test_the_helper_does_not_modify_the_pipeline_it_is_given(self):
        x, y, w = self._population()
        pipeline = build_candidate({"features": ["age", "bmi"]}, "logistic_regression")
        fit_weighted(pipeline, x, y, w)
        assert not hasattr(pipeline.named_steps["model"], "coef_")

    def test_out_of_fold_predictions_cover_every_row_for_both_fits(self):
        x, y, w = self._population()
        pipeline = build_candidate({"features": ["age", "bmi"]}, "logistic_regression")
        for weights in (None, w):
            predictions = oof_predictions(pipeline, x, y, weights)
            assert len(predictions) == len(y) and np.all((predictions > 0) & (predictions < 1))

    def test_decision_rule_adopts_weighted_only_when_calibration_improves_and_discrimination_holds(self):
        base = {"aucWeighted": 0.80, "aucUnweighted": 0.80, "brierWeighted": 0.1, "calibrationSlopeWeighted": 1.0, "calibrationInterceptWeighted": -0.3,
                "meanPredictedWeighted": 0.17, "prevalenceWeighted": 0.14, "meanPredictedUnweighted": 0.18, "prevalenceUnweighted": 0.18}
        better = {**base, "calibrationInterceptWeighted": 0.0, "meanPredictedWeighted": 0.14, "aucWeighted": 0.795}
        assert decide(base, better)["choice"] == "weighted"
        loses_discrimination = {**better, "aucWeighted": 0.77}
        assert decide(base, loses_discrimination)["choice"] == "unweighted"
        no_better_mean = {**better, "meanPredictedWeighted": 0.20}
        assert decide(base, no_better_mean)["choice"] == "unweighted"
        no_better_intercept = {**better, "calibrationInterceptWeighted": -0.5}
        assert decide(base, no_better_intercept)["choice"] == "unweighted"


class TestCommittedTableDesign:
    def test_design_columns_are_present_and_consistent(self):
        frame = pd.read_csv(NHANES_FILE)
        assert {"weight", "fastingWeight", "stratum", "psu"} <= set(frame.columns)
        assert frame["psu"].isin([1, 2, 3]).all()
        per_stratum = frame.groupby(["cycle", "stratum"])["psu"].nunique()
        assert per_stratum.min() >= 2 and len(per_stratum) > 50
        # a fasting glucose exists exactly for the fasting subsample
        assert frame["fastingGlucose"].notna().equals(frame["fastingWeight"].notna())

    def test_weighted_diabetes_prevalence_matches_published_nchs_figures(self):
        rows = {(row["indicator"], row["cycle"]): row for row in prevalence_table(repeats=40)}
        for indicator, cycles in PUBLISHED.items():
            for cycle, (percent, low, high) in cycles.items():
                ours = rows[(indicator, cycle)]["percent"]
                assert low <= ours <= high
                assert abs(ours - percent) < 0.8  # all within 0.4 points when this was written


class TestReportWiring:
    def test_report_sections_exist_and_name_the_method(self, cards):
        prevalence = prevalence_table(repeats=20)
        text = build_report(cards, prevalence, [{"indicator": "x", "cycle": "2017-2018", "n": 1, "percent": 1.0, "published": 1.0}])
        for heading in ("## Weighted versus unweighted fitting", "## Survey design and interval widths", "## Prevalence sanity check"):
            assert heading in text
        assert "Rao-Wu" in text and "UNWEIGHTED" in text
        assert "0.396579" in text

    def test_every_cross_check_card_says_how_it_was_fitted(self, cards):
        for card in cards.values():
            check = card["crossCheck"]
            weighting = check["weighting"]
            assert weighting["decision"]["choice"] in {"weighted", "unweighted"}
            assert weighting["statement"] in check["caveat"]
            assert ("Fitted with NHANES survey weights" in check["caveat"]) == (weighting["decision"]["choice"] == "weighted")

    def test_a_weighted_cross_check_reports_the_weighted_prevalence(self, engine, cards):
        for condition, check in engine.cross_checks.items():
            weighting = check.card["weighting"]
            if weighting["decision"]["choice"] == "weighted":
                assert check._prevalence() == pytest.approx(weighting["weighted"]["prevalenceWeighted"])
            else:
                assert check._prevalence() == pytest.approx(check.card["positives"] / check.card["rows"])

    def test_external_validation_on_nhanes_has_design_intervals(self, cards):
        model = cards["diabetes"]["externalValidation"][0]["subsets"]["all adults"]["model"]
        assert model["ciMethod"].startswith("design") and "ci95Naive" in model and "ci95Simple" in model
        design = model["ci95"]["calibrationIntercept"]
        naive = model["ci95Naive"]["calibrationIntercept"]
        assert design[1] - design[0] > naive[1] - naive[0]

    def test_development_data_tests_stay_with_patient_resampling(self, cards):
        model = cards["diabetes"]["crossCheck"]["externalValidation"][0]["subsets"]["all adults"]["model"]
        assert model["ciMethod"].startswith("patient bootstrap") and "ci95Naive" not in model


def _load_kp_script():
    import importlib.util
    from pathlib import Path

    spec = importlib.util.spec_from_file_location("kp_iphs_sanity", Path(__file__).resolve().parent.parent / "training" / "kp_iphs_sanity.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class TestPakistaniSanityCheck:
    def test_waist_cleaning_rule_reads_small_values_as_inches(self):
        kp = _load_kp_script()
        cleaned = kp.clean_waist(pd.Series([34.0, 85.0, 59.9, 60.0, 20.0, 400.0, np.nan]))
        assert cleaned.iloc[0] == pytest.approx(34 * 2.54)  # inches
        assert cleaned.iloc[1] == pytest.approx(85.0)  # centimetres
        assert cleaned.iloc[2] == pytest.approx(59.9 * 2.54)
        assert cleaned.iloc[3] == pytest.approx(60.0)  # the boundary is read as centimetres
        assert cleaned.iloc[4] == pytest.approx(50.8)  # 20 inches is 50.8 cm, inside the plausible range, so it is kept
        assert np.isnan(cleaned.iloc[5]) and np.isnan(cleaned.iloc[6])  # 400 cm is implausible; missing stays missing

    def test_prepare_drops_missing_codes_children_and_unanswered_diabetes(self):
        kp = _load_kp_script()
        raw = pd.DataFrame(
            {
                "AGE": [40.0, 40.0, 10.0, 55.0, 60.0],
                "SEX": [1.0, 2.0, 1.0, 2.0, 1.0],
                "BMI": [27.0, 99999.0, 20.0, 31.0, 28.0],
                "WAISTCIR": [90.0, 99999.0, 60.0, 34.0, 99999.0],
                "DM": [1.0, 2.0, 2.0, 99999.0, 2.0],
            }
        )
        table, counts = kp.prepare(raw)
        assert counts["rows"] == 5 and counts["adults"] == 4
        assert counts["diabetesNotAnswered"] == 1  # 99999 is a missing code, not an answer
        assert len(table) == 2 and table["diabetes"].tolist() == [1.0, 0.0]  # the 99999 BMI and the unanswered diabetes rows are not complete cases
        assert table["male"].tolist() == [1.0, 1.0]

    def test_reader_refuses_a_file_that_is_not_an_spss_data_file(self, tmp_path):
        kp = _load_kp_script()
        bad = tmp_path / "x.sav"
        bad.write_bytes(b"MZ" + b"\x00" * 500)
        with pytest.raises(ValueError):
            kp.read_sav(bad, ["AGE"])

    def test_committed_results_are_aggregate_only_and_carry_the_caveats(self):
        import json
        from pathlib import Path

        path = Path(__file__).resolve().parent.parent / "data" / "external" / "kp_iphs_sanity.json"
        results = json.loads(path.read_text(encoding="utf-8"))
        assert results["source"]["licence"] == "CC BY 4.0" and results["source"]["doi"].startswith("10.6084/m9.figshare")
        assert {"counts", "tests", "withinSurveyReference", "waistRule", "refit"} <= set(results)
        text = json.dumps(results).lower()
        assert "\"id\"" not in text and "seqn" not in text  # no individual rows
        assert results["tests"]["all adults"]["model"]["n"] == results["counts"]["completeCases"]

    def test_report_labels_it_as_weak_and_unable_to_validate_the_glucose_model(self, cards):
        import json
        from pathlib import Path

        results = json.loads((Path(__file__).resolve().parent.parent / "data" / "external" / "kp_iphs_sanity.json").read_text(encoding="utf-8"))
        text = build_report(cards, None, None, results)
        assert "Pakistani sanity check (weak)" in text and "SELF-REPORTED" in text.upper()
        assert "cannot validate the glucose-based Pima model" in text
        assert "not a validation of the model for Pakistani patients" in text

    def test_reader_refuses_crafted_headers_instead_of_looping_or_over_allocating(self, tmp_path):
        import struct

        kp = _load_kp_script()

        def sav(cases, records=b""):
            head = b"$FL2" + b"\x00" * 60 + struct.pack("<iiiii", 2, 1, 1, 0, cases) + struct.pack("<d", 100.0) + b"\x00" * (176 - 92)
            path = tmp_path / f"c{cases}{len(records)}.sav"
            path.write_bytes(head + records)
            return path

        with pytest.raises(ValueError):
            kp.read_sav(sav(-1), ["AGE"])  # unknown or negative case count
        with pytest.raises(ValueError):
            kp.read_sav(sav(10**9), ["AGE"])  # more cases than any survey here
        with pytest.raises(ValueError):  # a record-6 whose line count is negative would send the cursor backwards
            kp.read_sav(sav(5, struct.pack("<ii", 6, -5) + b"\x00" * 16), ["AGE"])
        with pytest.raises(ValueError):  # a record-7 whose size x count is absurd
            kp.read_sav(sav(5, struct.pack("<iiii", 7, 3, 2**30, 2**30) + b"\x00" * 16), ["AGE"])
