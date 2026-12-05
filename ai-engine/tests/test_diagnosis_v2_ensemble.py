"""Diagnosis 2.0, Phase 5: the knowledge model, the ensemble, and the three models in the pipeline.

The pipeline tests load the fitted files in models/diagnosis_v2/ (skipped when missing); nothing is trained here.
"""
import json

import numpy as np
import pytest

from diagnosis_v2.models.ensemble import EnsembleModel, agreement_table, simplex
from diagnosis_v2.models.knowledge import KnowledgeModel
from diagnosis_v2.models.train_core import MODEL_DIR
from diagnosis_v2.questioning import SymptomTable
from diagnosis_v2.schemas import CaseInput


def _table():
    freq = np.array([[0.9, 0.5, 0.1],    # disease a: rash typical
                     [0.1, 0.5, 0.9]])   # disease b: cough typical
    return SymptomTable(freq=freq, diseases=["a", "b"], symptoms=["rash", "fever", "cough"])


def test_knowledge_model_uses_present_and_absent_but_ignores_unasked():
    km = KnowledgeModel(_table())
    rash = np.array([[1, 0, 0]])
    p = km.predict_proba(rash, raw=True)[0]
    assert p[0] == pytest.approx(0.9)  # 0.9 vs 0.1, uniform prior
    no_cough = km.predict_proba(rash, np.array([[0, 0, 1]]), raw=True)[0]
    assert no_cough[0] > p[0]  # "no cough" counts against b
    unasked = km.predict_proba(np.array([[0, 1, 0]]), raw=True)[0]
    assert unasked == pytest.approx([0.5, 0.5])  # fever is equally common: nothing learned, nothing assumed


def test_temperature_softens_the_knowledge_model():
    km = KnowledgeModel(_table(), temperature=2.0)
    assert km.predict_proba(np.array([[1, 0, 0]]))[0, 0] < 0.9


class _Fixed:
    def __init__(self, p):
        self.p = np.array(p)

    def predict_proba(self, present, absent=None):
        return np.repeat(self.p[None, :], len(present), axis=0)


def test_ensemble_weighted_average_and_simplex():
    ens = EnsembleModel(members={"xgboost": _Fixed([0.8, 0.2]), "logistic": _Fixed([0.4, 0.6])},
                        weights={"xgboost": 0.75, "logistic": 0.25}, labels=["a", "b"])
    assert ens.predict_proba(np.zeros((1, 3)))[0] == pytest.approx([0.7, 0.3])
    grid = simplex(0.1)
    assert len(grid) == 66 and all(abs(sum(w) - 1) < 1e-9 for w in grid)


def test_agreement_table():
    probas = {"a": np.array([[0.9, 0.1], [0.6, 0.4]]), "b": np.array([[0.8, 0.2], [0.3, 0.7]])}
    out = agreement_table(probas, probas["a"], np.array([0, 0]))
    assert out["all_agree_share"] == 0.5 and out["accuracy_when_all_agree"] == 1.0


@pytest.fixture(scope="module")
def pipeline():
    if not (MODEL_DIR / "ensemble.joblib").exists():
        pytest.skip("Phase 5 not fitted (run training/train_diagnosis_v2_ensemble.py)")
    from diagnosis_v2.adapters.core import build_core_pipeline

    return build_core_pipeline()


def test_pipeline_reports_three_models_and_their_agreement(pipeline):
    report = pipeline.diagnose(CaseInput(symptoms=["high fever", "pain behind the eyes", "joint pain", "rash"]))
    assert {o.model for o in report.model_outputs} == {"xgboost_core", "knowledge", "logistic"}
    assert set(report.top.model_probabilities) == {"xgboost_core", "knowledge", "logistic"}
    assert report.agreement in {1 / 3, 2 / 3, 1.0}


def test_no_answers_switch_to_the_questioning_weights_and_lower_typical_diseases(pipeline):
    assert pipeline.answer_weights and pipeline.answer_weights["knowledge"] > 0
    base = CaseInput(symptoms=["fever", "headache", "body aches"])
    p0 = {d.disease: d.probability for d in pipeline.diagnose(base).diseases}
    no_eye_pain = CaseInput(symptoms=base.symptoms, answers={"pain_behind_the_eyes": False, "skin_rash": False})
    p1 = {d.disease: d.probability for d in pipeline.diagnose(no_eye_pain).diseases}
    assert p1["dengue"] < p0["dengue"]


def test_saved_report_compares_every_model_with_the_ensemble():
    path = MODEL_DIR / "phase5_report.json"
    if not path.exists():
        pytest.skip("Phase 5 not fitted")
    r = json.loads(path.read_text(encoding="utf-8"))
    assert set(r["test"]) == {"xgboost", "knowledge", "logistic", "ensemble"}
    assert abs(sum(r["weights"].values()) - 1) < 1e-6
    a = r["agreement"]["all"]
    assert a["accuracy_when_all_agree"] > a["accuracy_when_they_disagree"]
