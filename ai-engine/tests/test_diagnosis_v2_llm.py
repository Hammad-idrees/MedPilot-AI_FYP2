"""Phase 6: the MedGemma extraction fallback and reviewer, with a fake backend (no Modal, no GPU, no cost)."""
from __future__ import annotations

import json

import pytest

from diagnosis_v2.llm.base import BackendUnavailable, Completion
from diagnosis_v2.llm.extractor import LLMFallbackExtractor, read_answer
from diagnosis_v2.llm.json_out import parse_object
from diagnosis_v2.llm.modal_medgemma import MODELS, ModalMedGemma, size_from_env
from diagnosis_v2.llm.reviewer import LLMReviewer, build_prompt, should_review
from diagnosis_v2.data.vocabulary import SYMPTOM_LABELS
from diagnosis_v2.schemas import (AnswerSet, CaseInput, DiagnosisReport, DiseaseResult, Finding, Findings, Status)


class FakeBackend:
    name = "fake"
    model_id = "fake-model"

    def __init__(self, text: str = "", fail: bool = False) -> None:
        self.text, self.fail, self.calls = text, fail, []

    def available(self) -> bool:
        return not self.fail

    def generate(self, system, prompt, max_tokens=512, temperature=0.0):
        self.calls.append(prompt)
        if self.fail:
            raise BackendUnavailable("offline")
        return Completion(text=self.text, backend=self.name, model=self.model_id, seconds=0.1)


class FixedExtractor:
    def __init__(self, findings: Findings) -> None:
        self.findings = findings

    def extract(self, case):
        return self.findings


def finding(sid, present=True, source="text"):
    return Finding(id=sid, label=SYMPTOM_LABELS[sid], present=present, source=source)


# ---------------------------------------------------------------- JSON and switch

def test_parse_object_handles_fences_and_text():
    assert parse_object('Sure!\n```json\n{"a": 1}\n```') == {"a": 1}
    assert parse_object('answer: {"a": "x}y", "b": [1]} done') == {"a": "x}y", "b": [1]}
    assert parse_object("no json here") is None
    # an answer cut off mid-way (the model looped until max_tokens): the complete items are kept
    cut = '```json\n{"diseases": [{"id": "a", "claims": [{"text": "x", "cite": [1]}]}, {"id": "b", "claims": [{"text": "y'
    assert parse_object(cut, keys=("diseases",)) == {"diseases": [{"id": "a", "claims": [{"text": "x", "cite": [1]}]}]}
    assert parse_object('{"other": 1} {"diseases": []}', keys=("diseases",)) == {"diseases": []}


def test_size_switch(monkeypatch):
    monkeypatch.delenv("MEDGEMMA_MODEL", raising=False)
    assert size_from_env() == "4b"
    monkeypatch.setenv("MEDGEMMA_MODEL", "27B")
    assert ModalMedGemma().model_id == MODELS["27b"][0]
    monkeypatch.setenv("MEDGEMMA_MODEL", "9b")
    with pytest.raises(ValueError):
        size_from_env()


# ---------------------------------------------------------------- extraction

def test_read_answer_drops_unknown_ids_and_contradictions():
    text = json.dumps({"present": [{"id": "headache", "quote": "sar dard"}, {"id": "brain_fog", "quote": "x"},
                                   {"id": "vomiting", "quote": "ulti"}],
                       "absent": [{"id": "vomiting", "quote": "ulti nahi"}]})
    r = read_answer(text, SYMPTOM_LABELS)
    assert r.ok and r.present == {"headache": "sar dard"} and r.absent == {} and r.dropped == ["brain_fog"]


def test_quotes_must_be_the_patients_words_and_one_id_per_phrase():
    patient = "seene mein dabao, baayen baazu mein dard, bohat paseena"
    text = json.dumps({"present": [
        {"id": "chest_pressure", "quote": "seene mein dabao"}, {"id": "chest_pain", "quote": "seene mein dabao"},
        {"id": "sweating", "quote": "bohat paseena"}, {"id": "dehydration", "quote": "bohat paseena"},
        {"id": "fever", "quote": "tez bukhar"}], "absent": []})
    r = read_answer(text, SYMPTOM_LABELS, patient_text=patient, known={"sweating"})
    assert set(r.present) == {"chest_pressure", "chest_pain", "sweating"}   # pressure implies pain: both fine
    assert any(d.startswith("dehydration") for d in r.dropped)              # same words as sweating
    assert any(d.startswith("fever") for d in r.dropped)                    # not what the patient said
    r2 = read_answer(text, SYMPTOM_LABELS, patient_text=patient, known=set())
    assert "sweating" not in r2.present and "dehydration" not in r2.present  # ambiguous: both dropped


def test_llm_findings_always_get_a_review():
    r = report(Status.CONFIDENT)
    assert not should_review(r)
    r.findings.items.append(finding("headache", source="llm"))
    assert should_review(r)


def test_fallback_not_called_when_matcher_found_enough():
    backend = FakeBackend("{}")
    base = FixedExtractor(Findings(items=[finding("headache"), finding("vomiting")]))
    LLMFallbackExtractor(base, backend).extract(CaseInput(symptoms=["headache and vomiting"]))
    assert backend.calls == []


def test_fallback_adds_llm_findings_and_keeps_matcher():
    answer = '{"present": [{"id": "fever_high", "quote": "tez bukhar"}, {"id": "joint_pain", "quote": "jor dard"}], "absent": []}'
    base = FixedExtractor(Findings(items=[finding("joint_pain")], unrecognised=["tez bukhar"]))
    out = LLMFallbackExtractor(base, FakeBackend(answer)).extract(CaseInput(symptoms=["tez bukhar, jor dard"]))
    assert {"fever_high", "fever", "joint_pain"} <= out.present
    by_id = {f.id: f for f in out.items}
    assert by_id["joint_pain"].source == "text" and by_id["fever_high"].source == "llm"
    assert by_id["fever_high"].evidence == "tez bukhar"


def test_fallback_survives_backend_failure_and_bad_format():
    base = FixedExtractor(Findings(items=[finding("headache")]))
    case = CaseInput(symptoms=["kuch ajeeb sa"])
    assert LLMFallbackExtractor(base, FakeBackend(fail=True)).extract(case).present == {"headache"}
    assert LLMFallbackExtractor(base, FakeBackend("I think it is dengue")).extract(case).present == {"headache"}


# ---------------------------------------------------------------- review

def report(status=Status.UNCERTAIN, top="dengue", p=0.55):
    findings = Findings(items=[finding("fever_high"), finding("fever"), finding("joint_pain"), finding("skin_rash"),
                               finding("cough", present=False)])
    diseases = [DiseaseResult(top, top, p), DiseaseResult("malaria", "Malaria", 0.25),
                DiseaseResult("typhoid", "Typhoid", 0.1), DiseaseResult("heart_attack", "Heart attack", 0.01)]
    return DiagnosisReport(status=status, diseases=diseases, findings=findings,
                           answer_set=AnswerSet(diseases=[top, "malaria"], coverage=0.9, method="lac"))


def test_should_review_rules():
    assert should_review(report(Status.UNCERTAIN))
    assert not should_review(report(Status.CONFIDENT))
    assert should_review(report(Status.CONFIDENT, top="heart_attack", p=0.6))   # emergency in the set
    assert not should_review(DiagnosisReport(status=Status.INSUFFICIENT, diseases=[], findings=Findings()))


def test_prompt_is_deidentified_and_lists_ids():
    prompt = build_prompt(CaseInput(symptoms=["x"], age=25, sex="female", month=8), report())
    assert "August" in prompt and "month 8" not in prompt and "age 25" in prompt and "dengue" in prompt and "fever_high" in prompt and "55%" in prompt


def test_review_keeps_only_verified_ids():
    answer = json.dumps({
        "summary": "Dengue most likely in August.",
        "diseases": [{"id": "dengue", "supports": ["fever_high", "skin_rash", "headache"], "against": ["cough", "joint_pain", "not_a_symptom"],
                      "note": "check platelets"},
                     {"id": "covid", "supports": ["fever"]}],
        "dont_miss": [{"id": "malaria", "reason": "endemic"}, {"id": "ebola", "reason": "x"}],
        "tests": ["CBC with platelets", "NS1 antigen", "Malaria RDT", "", "LFT", "Blood culture", "Widal"]})
    review = LLMReviewer(FakeBackend(answer)).review(CaseInput(symptoms=["x"]), report())
    d = review.details["diseases"][0]
    assert d["supports"] == ["fever_high", "skin_rash"]                 # headache was not reported
    assert d["against"] == ["cough", "joint_pain"]                # a present finding may argue against a disease
    assert [x["id"] for x in review.details["diseases"]] == ["dengue"]
    assert [m["id"] for m in review.dont_miss] == ["malaria"]
    assert len(review.details["tests"]) == 5
    assert not review.verified and "disease:covid" in review.details["dropped"]
    assert "Dengue fever" in review.text                           # labels come from our lists, not the model
    assert "Malaria" in review.text and "Suggested tests" in review.text


def test_review_verified_when_clean_and_safe_on_failure():
    clean = json.dumps({"summary": "ok", "diseases": [{"id": "dengue", "supports": ["skin_rash"], "against": []}],
                        "dont_miss": [], "tests": ["CBC"]})
    assert LLMReviewer(FakeBackend(clean)).review(CaseInput(symptoms=["x"]), report()).verified
    failed = LLMReviewer(FakeBackend(fail=True)).review(CaseInput(symptoms=["x"]), report())
    assert failed.text == "" and not failed.verified and "error" in failed.details
    assert LLMReviewer(FakeBackend(clean)).review(CaseInput(symptoms=["x"]), report(Status.CONFIDENT)) is None
    empty = LLMReviewer(FakeBackend('{"something": "else"}')).review(CaseInput(symptoms=["x"]), report())
    assert not empty.verified and empty.details["error"]          # nothing usable: never verified
    wrapped = LLMReviewer(FakeBackend('{"review": ' + clean + "}")).review(CaseInput(symptoms=["x"]), report())
    assert wrapped.verified and "Dengue fever" in wrapped.text
