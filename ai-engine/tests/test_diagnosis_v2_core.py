"""Diagnosis 2.0, Phase 2: the core model's measures and the trained 30-disease model in the pipeline.

The model tests load the model already trained in models/diagnosis_v2/ (skipped when it is missing); nothing is trained here.
"""
import json

import numpy as np
import pytest

from diagnosis_v2.data.diseases import DISEASE_IDS
from diagnosis_v2.models import metrics
from diagnosis_v2.models.train_core import MODEL_DIR
from diagnosis_v2.schemas import CaseInput, Status


# ---------------------------------------------------------------- measures

def test_temper_keeps_ranking_and_softens():
    p = np.array([[0.7, 0.2, 0.1]])
    soft = metrics.temper(p, 2.0)
    assert soft.sum() == pytest.approx(1.0) and list(soft.argmax(axis=1)) == [0] and soft[0, 0] < 0.7
    assert metrics.temper(p, 1.0) == pytest.approx(p)


def test_fit_temperature_softens_overconfident_predictions():
    rng = np.random.default_rng(0)
    y = rng.integers(0, 3, 2000)
    right = rng.random(2000) < 0.6  # 60% accurate but 99% confident
    top = np.where(right, y, (y + 1) % 3)
    p = np.full((2000, 3), 0.005)
    p[np.arange(2000), top] = 0.99
    assert metrics.fit_temperature(p, y) > 1.5


def test_report_measures():
    p = np.array([[0.8, 0.1, 0.1], [0.2, 0.5, 0.3], [0.5, 0.3, 0.2]])
    r = metrics.report(p, np.array([0, 2, 1]), ["a", "b", "c"])
    assert r["top1_accuracy"] == pytest.approx(1 / 3, abs=1e-4)
    assert r["top3_accuracy"] == 1.0
    assert r["per_disease_recall"] == {"a": 1.0, "b": 0.0, "c": 0.0}


def test_balanced_log_loss_weights_classes_equally():
    p = np.array([[0.9, 0.1]] * 9 + [[0.9, 0.1]])
    y = np.array([0] * 9 + [1])
    assert metrics.nll(p, y, balanced=True) > metrics.nll(p, y)


# ---------------------------------------------------------------- the trained model

@pytest.fixture(scope="module")
def pipeline():
    if not (MODEL_DIR / "core.joblib").exists():
        pytest.skip("core model not trained (run training/train_diagnosis_v2.py)")
    from diagnosis_v2.adapters.core import build_core_pipeline

    return build_core_pipeline()


@pytest.mark.parametrize("symptoms, expected", [
    (["high fever", "pain behind the eyes", "joint pain", "rash"], "dengue"),
    (["crushing chest pain spreading to my left arm", "sweating", "nausea", "chest pain even at rest"], "heart_attack"),
    (["ear pain", "fever", "irritable"], "otitis_media"),
    (["excessive thirst", "passing large amounts of urine", "weight loss", "wounds heal slowly"], "diabetes"),
    (["itchy rash", "discoloured patches", "small bumps on skin"], "fungal_infection"),
    (["yellow eyes", "dark urine", "loss of appetite", "nausea"], "viral_hepatitis"),
])
def test_clear_cases_rank_the_right_disease_in_the_top_three(pipeline, symptoms, expected):
    report = pipeline.diagnose(CaseInput(symptoms=symptoms))
    assert report.status is not Status.INSUFFICIENT
    assert expected in [d.disease for d in report.diseases[:3]]
    assert sum(d.probability for d in report.diseases) == pytest.approx(1.0, abs=1e-3)
    assert set(d.disease for d in report.diseases) <= set(DISEASE_IDS)


def test_new_symptoms_reach_the_model_and_answers_are_used(pipeline):
    case = CaseInput(symptoms=["wheezing", "cough"], answers={"night_symptoms": True, "fever": False})
    report = pipeline.diagnose(case)
    assert {"wheezing", "breathlessness", "night_symptoms"} <= report.findings.present
    assert "fever" in report.findings.absent


def test_saved_report_shows_test_results_and_v1_comparison():
    path = MODEL_DIR / "core_report.json"
    if not path.exists():
        pytest.skip("core model not trained")
    report = json.loads(path.read_text(encoding="utf-8"))
    assert report["test"]["all"]["n"] > 10_000 and 0 <= report["test"]["all"]["top1_accuracy"] <= 1
    c = report["calibration"]
    assert c["validate_ece_real_after"] < c["validate_ece_real_before"]  # calibrated for the cases like the app's
    assert report["features"].startswith("symptoms only")
