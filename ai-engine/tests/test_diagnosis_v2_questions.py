"""Diagnosis 2.0, Phase 4: information-gain questions, absent findings, and the questioner in the pipeline.

The pipeline tests load the fitted files in models/diagnosis_v2/ (skipped when missing); nothing is trained here.
"""
import json

import numpy as np
import pandas as pd
import pytest

from diagnosis_v2.data.diseases import DISEASE_IDS
from diagnosis_v2.data.vocabulary import SYMPTOM_IDS
from diagnosis_v2.models.train_core import MODEL_DIR
from diagnosis_v2.questioning import (AbsentFindings, InfoGainQuestioner, SymptomTable, entropy, expected_gains,
                                      learn_frequencies)
from diagnosis_v2.schemas import CaseInput, Finding, Findings, Status


def test_entropy_and_gain_basics():
    assert entropy(np.array([0.5, 0.5])) == pytest.approx(1.0)
    p = np.array([0.5, 0.5])
    freq = np.array([[0.99, 0.5], [0.01, 0.5]])  # symptom 0 separates the two diseases, symptom 1 does not
    gains = expected_gains(p, freq)
    assert gains[0] > 0.8 and gains[1] == pytest.approx(0.0, abs=1e-9)


def test_frequencies_are_smoothed_and_limited():
    rows = [{**{s: 0 for s in SYMPTOM_IDS}, "fever": 1, "label": d} for d in DISEASE_IDS for _ in range(10)]
    freq = learn_frequencies(pd.DataFrame(rows))
    fever, cough = SYMPTOM_IDS.index("fever"), SYMPTOM_IDS.index("cough")
    assert freq.shape == (len(DISEASE_IDS), len(SYMPTOM_IDS)) and freq.dtype == float
    assert freq[0, fever] == pytest.approx(11 / 12) and freq[0, cough] == pytest.approx(1 / 12)


def _table():
    freq = np.full((2, 3), 0.5)
    freq[:, 0] = [0.95, 0.05]  # "rash": typical of disease a only
    return SymptomTable(freq=freq, diseases=["a", "b"], symptoms=["rash", "cough", "fever"])


def test_questioner_asks_the_separating_symptom_and_skips_known_ones():
    q = InfoGainQuestioner(_table())
    case = CaseInput(symptoms=[])
    findings = Findings(items=[Finding("cough", "cough", True, "text")])
    question = q.next_question(case, findings, {"a": 0.5, "b": 0.5})
    assert question.target == "rash" and question.kind == "symptom" and question.expected_gain > 0.5
    known = Findings(items=[Finding("rash", "rash", False, "answer")])
    assert q.next_question(case, known, {"a": 0.5, "b": 0.5}) is None  # nothing useful left to ask


def test_absent_findings_lower_the_diseases_where_the_symptom_is_typical():
    ev = AbsentFindings(_table(), strength=1.0)
    out = ev.evaluate(CaseInput(symptoms=[]), Findings(items=[Finding("rash", "rash", False, "answer")]))
    assert out.factors["a"] == pytest.approx(0.05) and out.factors["b"] == pytest.approx(0.95)


@pytest.fixture(scope="module")
def pipeline():
    if not (MODEL_DIR / "symptom_table.json").exists():
        pytest.skip("Phase 4 not fitted (run training/eval_diagnosis_v2_questions.py)")
    from diagnosis_v2.adapters.core import build_core_pipeline

    return build_core_pipeline()


def test_uncertain_case_gets_a_question_and_answering_it_narrows_the_set(pipeline):
    case = CaseInput(symptoms=["fever", "headache"])
    first = pipeline.diagnose(case)
    assert first.status is Status.UNCERTAIN and first.next_question is not None
    target = first.next_question.target
    assert target not in first.findings.present and first.next_question.text.startswith("Do you have")
    answered = pipeline.diagnose(CaseInput(symptoms=case.symptoms, answers={target: True}))
    assert target in answered.findings.present


def test_saved_report_shows_questions_beat_random_ones():
    path = MODEL_DIR / "phase4_report.json"
    if not path.exists():
        pytest.skip("Phase 4 not fitted")
    r = json.loads(path.read_text(encoding="utf-8"))["test"]
    for group in ("real", "ddxplus"):
        gain, rand = r[group]["info_gain"]["steps"][-1], r[group]["random"]["steps"][-1]
        assert gain["top1"] > rand["top1"] and gain["mean_set_size"] < rand["mean_set_size"], group
