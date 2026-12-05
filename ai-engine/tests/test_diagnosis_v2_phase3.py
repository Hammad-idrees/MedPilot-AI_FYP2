"""Diagnosis 2.0, Phase 3: context priors (age, sex, season) and conformal answer sets.

The pipeline tests load the fitted files in models/diagnosis_v2/ (skipped when missing); nothing is trained here.
"""
import json

import numpy as np
import pandas as pd
import pytest

from diagnosis_v2 import conformal
from diagnosis_v2.context import SEASON, ContextPrior, age_band, learn_factors
from diagnosis_v2.data.diseases import DISEASE_IDS
from diagnosis_v2.models.train_core import MODEL_DIR
from diagnosis_v2.schemas import CaseInput, Status


# ---------------------------------------------------------------- context priors

def test_age_bands():
    assert [age_band(a) for a in (0, 4.9, 5, 29, 30, 59, 60, 95)] == ["0-4", "0-4", "5-14", "15-29", "30-44", "45-59", "60+", "60+"]
    assert age_band(None) is None


def _frame():
    rows = []
    for d in DISEASE_IDS:
        for i in range(40):
            child = d == "chickenpox" or (d == "dengue" and i % 2)
            rows.append({"label": d, "age": 6 if child else 40, "sex": "F" if d == "uti" or i % 2 else "M"})
    return pd.DataFrame(rows)


def test_learned_factors_favour_the_diseases_common_in_that_group():
    learned = learn_factors(_frame())
    assert learned["age"]["chickenpox"]["5-14"] > 3 > 1 > learned["age"]["heart_attack"]["5-14"]
    assert learned["sex"]["uti"]["F"] > 1 > learned["sex"]["uti"]["M"]
    assert all(0.1 <= v <= 10 for d in learned["age"].values() for v in d.values())


def test_context_prior_reports_used_and_missing_items_and_season():
    learned = learn_factors(_frame())
    prior = ContextPrior(age=learned["age"], sex=learned["sex"])
    out = prior.evaluate(CaseInput(symptoms=[], age=7, month=9))
    assert out.factors["chickenpox"] > 1 and out.factors["dengue"] > 1
    assert [u["item"] for u in out.used] == ["age", "month"] and out.not_used[0]["item"] == "sex"
    winter = prior.evaluate(CaseInput(symptoms=[], month=1)).factors
    assert winter["influenza"] > 1 > winter["dengue"]


def test_season_tables_cover_every_month_and_stay_moderate():
    for d, entry in SEASON.items():
        assert d in DISEASE_IDS and entry["source"]
        assert sorted(entry["months"]) == list(range(1, 13))
        assert all(0.25 <= f <= 2.5 for f in entry["months"].values())


# ---------------------------------------------------------------- conformal

def test_conformal_quantile_and_coverage_on_simulated_cases():
    rng = np.random.default_rng(0)
    n, k = 4000, 5
    logits = rng.normal(size=(n, k))
    p = np.exp(logits) / np.exp(logits).sum(axis=1, keepdims=True)
    y = np.array([rng.choice(k, p=row) for row in p])  # the model is calibrated by construction
    cal, test = slice(0, 2000), slice(2000, None)
    for method in ("lac", "aps"):
        q = conformal.quantile(conformal.scores(p[cal], y[cal], method), 0.1)
        result = conformal.evaluate(p[test], y[test], q, method)
        assert 0.87 <= result["coverage"] <= 0.94, method


def test_conformal_set_always_holds_the_top_disease_and_too_few_cases_give_everything():
    labels = ["a", "b", "c"]
    s = conformal.ConformalSets(q=0.0, alpha=0.1, method="lac", labels=labels)
    assert s.answer_set({"a": 0.5, "b": 0.3, "c": 0.2}).diseases == ["a"] and not s.abstain({"a": 0.5, "b": 0.3, "c": 0.2})
    wide = conformal.ConformalSets(q=0.75, alpha=0.1, method="lac", labels=labels)
    assert wide.answer_set({"a": 0.5, "b": 0.3, "c": 0.2}).diseases == ["a", "b"] and wide.abstain({"a": 0.5, "b": 0.3, "c": 0.2})
    assert conformal.quantile(np.array([0.1, 0.2]), 0.1) == 1.0


# ---------------------------------------------------------------- fitted files in the pipeline

@pytest.fixture(scope="module")
def pipeline():
    if not (MODEL_DIR / "conformal.json").exists():
        pytest.skip("Phase 3 not fitted (run training/fit_diagnosis_v2_phase3.py)")
    from diagnosis_v2.adapters.core import build_core_pipeline

    return build_core_pipeline()


def test_pipeline_gives_an_answer_set_and_uses_context(pipeline):
    case = CaseInput(symptoms=["high fever", "headache", "body aches", "chills"], age=25, sex="male", month=9)
    report = pipeline.diagnose(case)
    assert report.answer_set.method.startswith("conformal-lac") and report.answer_set.coverage == pytest.approx(0.9)
    assert report.answer_set.diseases[0] == report.top.disease
    assert report.status is (Status.UNCERTAIN if len(report.answer_set.diseases) > 1 else Status.CONFIDENT)
    assert "context" in report.top.factors or any(e.source == "context" for e in report.evidence)


def test_monsoon_raises_dengue_over_winter(pipeline):
    symptoms = ["high fever", "headache", "body aches", "pain behind the eyes"]
    p = {m: {d.disease: d.probability for d in pipeline.diagnose(CaseInput(symptoms=symptoms, month=m)).diseases}
         for m in (1, 9)}
    assert p[9]["dengue"] > p[1]["dengue"]


def test_saved_report_meets_the_coverage_target_on_real_test_cases():
    path = MODEL_DIR / "phase3_report.json"
    if not path.exists():
        pytest.skip("Phase 3 not fitted")
    c = json.loads(path.read_text(encoding="utf-8"))["conformal"]
    for bucket, result in c["methods"][c["chosen"]]["test_real"].items():  # overall and for 2 / 3 / 4+ symptoms
        assert result["coverage"] >= 0.85, bucket  # 90% target; small test set


def test_mondrian_sets_are_wider_for_patients_who_give_fewer_symptoms():
    from diagnosis_v2.schemas import Finding, Findings

    s = conformal.ConformalSets(q=0.5, alpha=0.1, method="lac", labels=["a", "b", "c"], q_by_bucket={"2": 0.9, "3": 0.7, "4+": 0.5})
    p = {"a": 0.55, "b": 0.3, "c": 0.15}
    few = Findings(items=[Finding(x, x, True, "text") for x in ("fever_high", "fever", "cough")])  # 2 distinct
    many = Findings(items=[Finding(x, x, True, "text") for x in ("fever", "cough", "rash", "headache")])
    assert s.answer_set(p, few).diseases == ["a", "b", "c"] and s.answer_set(p, many).diseases == ["a"]
    assert conformal.bucket(None) == "4+" and conformal.bucket(1) == "2"
