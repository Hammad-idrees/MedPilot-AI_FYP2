import json

import numpy as np
import pandas as pd
import pytest

from diagnosis_engine.data import ITACHI_DISEASES, ITACHI_SYMPTOMS, RAW_DIR, load_itachi, load_s2d
from diagnosis_engine.evaluation import abstention_curve, brier, choose_threshold, mcnemar, reliability
from diagnosis_engine.modeling import Calibrator, augment, sample_subset
from diagnosis_engine.predict import symptoms_from_vitals
from diagnosis_engine.vocabulary import DISEASE_IDS, SYMPTOM_IDS


# ---------------------------------------------------------------- data

def test_every_itachi_symptom_of_the_chosen_diseases_is_mapped():
    raw = pd.read_csv(RAW_DIR / "dataset.csv")
    raw["Disease"] = raw["Disease"].str.strip()
    names = {v.strip() for v in raw[raw["Disease"].isin(ITACHI_DISEASES)].filter(like="Symptom").stack() if isinstance(v, str)}
    assert names <= set(ITACHI_SYMPTOMS)
    assert all(set(ids) <= set(SYMPTOM_IDS) for ids in ITACHI_SYMPTOMS.values())


DDX_ONLY = {"influenza", "bronchitis", "pharyngitis", "sinusitis"}


def test_itachi_duplicates_are_removed():
    frame, stats = load_itachi()
    assert stats["rows_for_these_diseases"] == 120 * len(ITACHI_DISEASES)  # 120 rows per itachi disease name
    assert len(frame) == stats["distinct_cases_used"] < 200
    assert not frame.duplicated(SYMPTOM_IDS + ["label"]).any()
    assert set(frame["label"]) == set(DISEASE_IDS) - DDX_ONLY


def test_s2d_conversion_and_matcher_coverage():
    frame, stats = load_s2d()
    assert set(frame["label"]) == set(DISEASE_IDS) - {"tuberculosis", "gastroenteritis"} - DDX_ONLY
    assert (frame[SYMPTOM_IDS].sum(axis=1) >= 2).all()
    # the matcher was written from the first 20 sentences per disease; on the rest it must still read most sentences
    assert stats["matcher_coverage"]["unseen_sentences"]["with_at_least_2_symptoms"] >= 0.9


@pytest.mark.skipif(not (RAW_DIR / "ddxplus" / "release_test_patients.zip").exists(), reason="DDXPlus not downloaded")
def test_ddxplus_maps_evidence_to_symptoms_and_holds_out_patients():
    from diagnosis_engine.data import DDX_DISEASES, _ddx_symptoms, load_ddxplus

    assert _ddx_symptoms("['E_91', 'E_201', 'E_55_@_V_148', 'E_55_@_V_89', 'E_130_@_V_86', 'E_204_@_V_10']") == frozenset(
        {"fever", "cough", "throat_irritation", "sinus_pressure"})
    train, held_out, stats = load_ddxplus()
    assert set(train["label"]) == set(held_out["label"]) == set(DDX_DISEASES.values())
    # held-out patients are different people from the training ones
    assert not set(train["row_id"]) & set(held_out["row_id"])
    assert stats["held_out_cases"] > 1500 and (train[SYMPTOM_IDS].sum(axis=1) >= 2).all()


def test_augmentation_is_balanced_and_adds_realistic_overlap():
    frame, _ = load_itachi()
    rng = np.random.default_rng(0)
    X, y = augment(frame, 200, rng, noise=0.0, include_originals=False)
    counts = pd.Series(y).value_counts()
    assert counts.min() == counts.max() == 200
    own = {label: set().union(*[set(np.array(SYMPTOM_IDS)[row.astype(bool)]) for row in frame[frame.label == label][SYMPTOM_IDS].to_numpy()])
           for label in set(y)}
    every = set().union(*own.values())
    outside = 0
    for row, label in zip(X, y):
        symptoms = set(np.array(SYMPTOM_IDS)[row.astype(bool)])
        assert symptoms <= every  # overlap comes from other diseases' symptoms, never from nowhere (noise is off)
        outside += bool(symptoms - own[label])
    # most simulated entries carry a symptom of another disease, as real presentations do, but not all of them
    assert 0.3 < outside / len(y) < 0.9


def test_sampling_keeps_implied_symptoms():
    rng = np.random.default_rng(1)
    for _ in range(20):
        s = sample_subset({"fever", "fever_high", "cough", "chills"}, 2, rng)
        if "fever_high" in s:
            assert "fever" in s


# ---------------------------------------------------------------- metrics

def test_metric_helpers():
    p = np.zeros((4, len(DISEASE_IDS)))
    p[:, 0] = [0.9, 0.9, 0.6, 0.6]
    p[:, 1] = 1 - p[:, 0]
    y = np.array(["dengue", "dengue", "dengue", "malaria"])
    assert brier(p, y) == pytest.approx(np.mean([0.02, 0.02, 0.32, 0.72]))
    ece, bins = reliability(p, y)
    assert 0 <= ece <= 1 and sum(b["n"] for b in bins) == 4
    curve = abstention_curve(p, y)
    assert curve[0]["coverage"] == 1.0
    assert choose_threshold(curve, 0.9, 0.5)["threshold"] >= 0.65


def test_mcnemar():
    a = np.array([True] * 10 + [False] * 2)
    b = np.array([True] * 2 + [False] * 10)
    r = mcnemar(a, b)
    assert r["a_right_b_wrong"] == 8 and r["a_wrong_b_right"] == 0 and r["significant_at_0_05"]
    assert mcnemar(a, a)["p_value"] == 1.0


def test_tempering_softens_but_never_reorders():
    from diagnosis_engine.modeling import temper

    rng = np.random.default_rng(5)
    p = rng.dirichlet(np.ones(len(DISEASE_IDS)) * 0.2, size=50)
    p[:, -1] = 0  # a disease the model cannot predict stays at zero
    p = p / p.sum(axis=1, keepdims=True)
    q = temper(p, 2.0)
    assert np.allclose(q.sum(axis=1), 1)
    assert (np.argsort(-p, axis=1)[:, :3] == np.argsort(-q, axis=1)[:, :3]).all()
    assert (q.max(axis=1) <= p.max(axis=1) + 1e-12).all()
    assert (q[:, -1] == 0).all()
    assert np.allclose(temper(p, 1.0), p)


def test_card_reports_tempering_and_overlap(diagnosis_dir):
    card = json.loads((diagnosis_dir / "diagnosis_card.json").read_text(encoding="utf-8"))
    ev = card["evaluation"]
    assert ev["tempering"]["shift_temperature"] >= 1 and ev["tempering"]["fitted_on_hardest_entries"] > 0
    assert set(ev["robustness_with_overlap"]) == set(ev["robustness_by_symptom_count"])
    assert ev["abstention"]["curve_realistic"]


def test_no_classic_case_is_shown_as_certain(diagnosis_engine):
    out = diagnosis_engine.predict(["cough for 3 weeks", "blood in sputum", "weight loss", "night sweats", "mild fever"])
    assert out["top"][0]["probability"] < 0.99
    assert out["top"][1]["probability"] > 0.005  # a real second diagnosis, not zero


@pytest.mark.parametrize("method", ["none", "temperature", "sigmoid", "isotonic"])
def test_calibrators_return_probabilities(method):
    rng = np.random.default_rng(3)
    raw = rng.dirichlet(np.ones(len(DISEASE_IDS)), size=200)
    y = np.array(DISEASE_IDS)[raw.argmax(axis=1)]
    out = Calibrator(method).fit(raw, y).transform(raw)
    assert out.shape == raw.shape
    assert np.allclose(out.sum(axis=1), 1.0)
    assert (out >= 0).all()


# ---------------------------------------------------------------- trained model (small settings)

def test_card_is_written_and_complete(diagnosis_dir):
    card = json.loads((diagnosis_dir / "diagnosis_card.json").read_text(encoding="utf-8"))
    ev = card["evaluation"]
    for key in ("nested_cv", "model_comparison", "mcnemar", "calibration_comparison", "robustness_by_symptom_count",
                "abstention", "profile_recovery_3_symptoms", "cross_dataset", "matcher_coverage"):
        assert key in ev
    assert set(ev["model_comparison"]) == {"naive_bayes", "logistic_regression", "random_forest", "gradient_boosting", "svm", "knn",
                                           "neural_network", "ensemble", "stacking"}
    assert all("fit_seconds" in m and "predict_ms_per_case" in m for m in ev["model_comparison"].values())
    assert ev["mcnemar"]["best"] in ev["model_comparison"] and ev["mcnemar"]["best"] not in ev["mcnemar"]["versus"]
    assert card["selected_model"]["description"]
    assert card["evidence"]["examples"] and card["limitations"]


def test_prediction_shape(diagnosis_engine):
    out = diagnosis_engine.predict(["high fever", "pain behind the eyes", "joint pain", "rash", "no cough"])
    assert out["status"] in ("ok", "uncertain")
    assert len(out["probabilities"]) == len(DISEASE_IDS)
    assert sum(p["probability"] for p in out["probabilities"]) == pytest.approx(1.0, abs=1e-3)
    assert len(out["top"]) == 3
    assert out["top"][0]["disease"] == "dengue"
    assert {s["id"] for s in out["symptoms"]["negated"]} == {"cough"}
    factors = out["top"][0]["symptomFactors"]
    assert factors and all(f["oddsRatio"] > 0 for f in factors)
    # the top disease's own symptoms raise its odds even when its probability is already near 100%
    assert any(f["oddsRatio"] > 1.2 for f in factors)
    # sorted by size of effect on the odds scale
    sizes = [abs(np.log(f["oddsRatio"])) for f in factors]
    assert sizes == sorted(sizes, reverse=True)


def test_lab_evidence_changes_the_ranking(diagnosis_engine):
    symptoms = ["fever", "vomiting", "loss of appetite", "abdominal pain"]
    without = diagnosis_engine.predict(symptoms)
    labs = [{"code": "ALT", "name": "ALT", "value": 950, "unit": "U/L", "daysAgo": 1},
            {"code": "BILT", "name": "Total bilirubin", "value": 4.2, "unit": "mg/dL", "daysAgo": 1}]
    with_labs = diagnosis_engine.predict(symptoms, labs=labs)
    p = lambda out, d: next(x["probability"] for x in out["probabilities"] if x["disease"] == d)  # noqa: E731
    assert p(with_labs, "viral_hepatitis") > p(without, "viral_hepatitis")
    assert [u["code"] for u in with_labs["evidence"]["used"]] == ["ALT", "BILT"]


def test_every_selected_lab_appears_in_the_answer(diagnosis_engine):
    labs = [{"code": c, "name": c, "value": v, "unit": u, "daysAgo": 0}
            for c, v, u in [("PLT", 70, "x10^3/uL"), ("HB", 12, "g/dL"), ("TSH", 3, "mIU/L"), ("WBC", 3.2, "x10^3/uL")]]
    out = diagnosis_engine.predict(["fever", "headache"], labs=labs)
    ev = out["evidence"]
    assert sorted([u["code"] for u in ev["used"]] + [n["code"] for n in ev["notUsed"]]) == sorted(l["code"] for l in labs)


def test_too_few_symptoms(diagnosis_engine):
    out = diagnosis_engine.predict(["fever", "high fever", "feeling heavy"])
    assert out["status"] == "insufficient_symptoms" and out["inScope"] is False
    assert out["probabilities"] == [] and out["symptoms"]["unrecognised"] == ["feeling heavy"]


def test_vitals_become_symptoms(diagnosis_engine):
    assert symptoms_from_vitals({"temperatureC": 39.4, "heartRate": 118}) == [
        {"symptom": "fever_high", "from": "temperature 39.4 C"}, {"symptom": "fast_heart_rate", "from": "heart rate 118/min"}]
    assert symptoms_from_vitals({"temperatureC": 38.2, "daysAgo": 10}) == []
    out = diagnosis_engine.predict(["cough"], vitals={"temperatureC": 39.0})
    assert out["status"] != "insufficient_symptoms"  # cough + fever from the thermometer
    # a symptom the doctor explicitly negated is not re-added from the vitals
    out = diagnosis_engine.predict(["cough", "no fast heart rate", "chest pain"], vitals={"heartRate": 120})
    assert "fast_heart_rate" not in {s["id"] for s in out["symptoms"]["used"]}
