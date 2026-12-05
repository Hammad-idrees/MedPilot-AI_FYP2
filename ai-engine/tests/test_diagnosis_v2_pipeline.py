"""Diagnosis 2.0, Phase 0: the pipeline, its stage contracts, and parity with v1 through the adapters."""
import json

import pytest

from diagnosis_v2.interfaces import DiseaseModel, EvidenceSource, FindingExtractor, Questioner, UncertaintyModel
from diagnosis_v2.llm.base import BackendUnavailable, LLMBackend
from diagnosis_v2.llm.modal_medgemma import ModalMedGemma
from diagnosis_v2.pipeline import DiagnosisPipeline, agreement, apply_evidence, ensemble, normalise
from diagnosis_v2.schemas import (AnswerSet, CaseInput, EvidenceOutput, Finding, Findings, LabResult, ModelOutput,
                                  Question, Review, Status)


# ---------------------------------------------------------------- fakes

class FixedExtractor:
    def __init__(self, present=(), absent=()):
        self.present, self.absent = present, absent

    def extract(self, case):
        return Findings(items=[Finding(s, s, True, "text") for s in self.present]
                        + [Finding(s, s, False, "text") for s in self.absent])


class FixedModel:
    def __init__(self, name, probabilities):
        self.name, self.probabilities, self.diseases = name, probabilities, list(probabilities)

    def predict(self, findings):
        return ModelOutput(self.name, dict(self.probabilities))


class FixedEvidence:
    name = "labs_vitals"

    def __init__(self, factors):
        self.factors = factors

    def evaluate(self, case):
        return EvidenceOutput(self.name, dict(self.factors))


class Threshold:
    def __init__(self, t):
        self.t = t

    def answer_set(self, p):
        return AnswerSet([max(p, key=p.get)], 0.9, "top-1")

    def abstain(self, p):
        return max(p.values()) < self.t


class AskRash:
    def next_question(self, case, findings, p):
        return Question("rash", "symptom", "Is there a rash?", 0.4)


class EchoReviewer:
    def review(self, case, report):
        return Review("fake", f"top is {report.top.disease}")


LABELS = {"dengue": "Dengue", "malaria": "Malaria", "typhoid": "Typhoid"}


def pipeline(**overrides):
    parts = dict(extractor=FixedExtractor(present=("fever", "rash")),
                 models=[FixedModel("a", {"dengue": 0.6, "malaria": 0.3, "typhoid": 0.1})], labels=LABELS)
    parts.update(overrides)
    return DiagnosisPipeline(**parts)


# ---------------------------------------------------------------- the maths

def test_ensemble_is_a_weighted_average_and_sums_to_one():
    a = ModelOutput("a", {"dengue": 0.8, "malaria": 0.2})
    b = ModelOutput("b", {"dengue": 0.2, "malaria": 0.8})
    assert ensemble([a, b], {}) == pytest.approx({"dengue": 0.5, "malaria": 0.5})
    assert ensemble([a, b], {"a": 3, "b": 1}) == pytest.approx({"dengue": 0.65, "malaria": 0.35})


def test_a_disease_a_model_does_not_cover_counts_as_zero_for_it():
    a = ModelOutput("a", {"dengue": 1.0})
    b = ModelOutput("b", {"dengue": 0.5, "malaria": 0.5})
    assert ensemble([a, b], {}) == pytest.approx({"dengue": 0.75, "malaria": 0.25})


def test_evidence_is_bayes_in_odds_form():
    p = {"dengue": 0.5, "malaria": 0.5}
    assert apply_evidence(p, [EvidenceOutput("labs", {"dengue": 4.0})]) == pytest.approx({"dengue": 0.8, "malaria": 0.2})
    # factors from several sources multiply
    both = [EvidenceOutput("labs", {"dengue": 2.0}), EvidenceOutput("context", {"dengue": 2.0})]
    assert apply_evidence(p, both) == pytest.approx({"dengue": 0.8, "malaria": 0.2})


def test_agreement_counts_models_that_share_the_final_top_disease():
    outs = [ModelOutput("a", {"dengue": 0.7, "malaria": 0.3}), ModelOutput("b", {"dengue": 0.4, "malaria": 0.6})]
    assert agreement(outs, "dengue") == 0.5
    assert agreement(outs[:1], "dengue") is None


def test_normalise_refuses_all_zero():
    with pytest.raises(ValueError):
        normalise({"dengue": 0.0})


# ---------------------------------------------------------------- the pipeline

def test_the_fakes_satisfy_the_stage_contracts():
    assert isinstance(FixedExtractor(), FindingExtractor)
    assert isinstance(FixedModel("a", {}), DiseaseModel)
    assert isinstance(FixedEvidence({}), EvidenceSource)
    assert isinstance(Threshold(0.4), UncertaintyModel)
    assert isinstance(AskRash(), Questioner)
    assert isinstance(ModalMedGemma(), LLMBackend)


def test_too_few_findings_gives_no_probabilities():
    report = pipeline(extractor=FixedExtractor(present=("fever",))).diagnose(CaseInput(symptoms=["fever"]))
    assert report.status is Status.INSUFFICIENT and report.diseases == [] and "Fewer than 2" in report.message


def test_confident_case_is_ranked_with_each_models_view_and_evidence():
    p = pipeline(models=[FixedModel("a", {"dengue": 0.6, "malaria": 0.3, "typhoid": 0.1}),
                         FixedModel("b", {"dengue": 0.4, "malaria": 0.5, "typhoid": 0.1})],
                 evidence_sources=[FixedEvidence({"dengue": 3.0})], uncertainty=Threshold(0.4), questioner=AskRash())
    report = p.diagnose(CaseInput(symptoms=["fever", "rash"]))
    assert report.status is Status.CONFIDENT
    assert [d.disease for d in report.diseases] == ["dengue", "malaria", "typhoid"]
    assert report.top.model_probabilities == {"a": 0.6, "b": 0.4}
    assert report.top.factors == {"labs_vitals": 3.0}
    assert report.agreement == 0.5
    assert report.next_question is None  # questions are asked only when uncertain
    assert sum(d.probability for d in report.diseases) == pytest.approx(1.0)


def test_uncertain_case_asks_the_next_question():
    p = pipeline(models=[FixedModel("a", {"dengue": 0.35, "malaria": 0.34, "typhoid": 0.31})],
                 uncertainty=Threshold(0.4), questioner=AskRash())
    report = p.diagnose(CaseInput(symptoms=["fever", "rash"]))
    assert report.status is Status.UNCERTAIN and report.next_question.target == "rash"


def test_review_is_on_demand_and_cannot_change_probabilities():
    p = pipeline(reviewer=EchoReviewer())
    case = CaseInput(symptoms=["fever", "rash"])
    report = p.diagnose(case)
    before = [d.probability for d in report.diseases]
    assert report.review is None
    assert p.review(case, report).text == "top is dengue"
    assert [d.probability for d in report.diseases] == before


def test_report_serialises_to_json():
    data = pipeline(uncertainty=Threshold(0.4)).diagnose(CaseInput(symptoms=["fever", "rash"])).to_dict()
    assert json.loads(json.dumps(data))["status"] == "confident"
    assert data["findings"]["present"] == ["fever", "rash"]


# ---------------------------------------------------------------- v1 adapters

def test_v1_extractor_merges_text_vitals_and_answers():
    from diagnosis_v2.adapters.v1 import V1FindingExtractor

    case = CaseInput(symptoms=["headache", "no cough"], vitals={"temperatureC": 39.4, "daysAgo": 0},
                     answers={"skin_rash": True, "vomiting": False, "not_a_symptom": True})
    findings = V1FindingExtractor().extract(case)
    by_id = {f.id: f for f in findings.items}
    assert {"headache", "fever_high", "skin_rash"} <= findings.present
    assert by_id["fever_high"].source == "vitals" and by_id["skin_rash"].source == "answer"
    assert {"cough", "vomiting"} <= findings.absent
    assert "not_a_symptom" not in by_id


CASES = [
    CaseInput(symptoms=["high fever", "headache", "body aches", "chills"]),
    CaseInput(symptoms=["high fever", "headache", "body aches", "chills"],
              labs=[LabResult("PLT", "Platelets", 68, "x10^3/uL", 0), LabResult("WBC", "White blood cells", 3.1, "x10^3/uL", 0)]),
    CaseInput(symptoms=["fever", "cough", "chest pain"], vitals={"spo2": 90, "respiratoryRate": 28, "daysAgo": 0}),
    CaseInput(symptoms=["fever", "headache"]),
    CaseInput(symptoms=["feeling heavy"]),
]


@pytest.fixture(scope="module")
def trained_v1():
    """The model already trained in models/ (loads in about a second); skipped when it has not been trained."""
    from diagnosis_engine.predict import MODEL_DIR, DiagnosisEngine
    from diagnosis_v2.adapters.v1 import build_v1_pipeline

    if not (MODEL_DIR / "diagnosis.joblib").exists():
        pytest.skip("no trained diagnosis model in models/ (run training/train_diagnosis.py)")
    return DiagnosisEngine(MODEL_DIR), build_v1_pipeline(MODEL_DIR)


@pytest.mark.parametrize("case", CASES)
def test_v2_with_v1_adapters_reproduces_v1_exactly(trained_v1, case):
    engine, v2_pipeline = trained_v1
    labs = [{"code": l.code, "name": l.name, "value": l.value, "unit": l.unit, "daysAgo": l.days_ago} for l in case.labs]
    v1 = engine.predict(case.symptoms, case.vitals, labs)
    v2 = v2_pipeline.diagnose(case)

    expected_status = {"ok": Status.CONFIDENT, "uncertain": Status.UNCERTAIN, "insufficient_symptoms": Status.INSUFFICIENT}
    assert v2.status is expected_status[v1["status"]]
    assert {d.disease: round(d.probability, 4) for d in v2.diseases} == {p["disease"]: p["probability"] for p in v1["probabilities"]}
    assert sorted(v2.findings.present) == sorted(s["id"] for s in v1["symptoms"]["used"])


# ---------------------------------------------------------------- language-model client

def test_modal_medgemma_reports_unavailable_instead_of_crashing(monkeypatch):
    import modal

    def not_deployed(*args, **kwargs):
        raise RuntimeError("app not found")

    monkeypatch.setattr(modal.Cls, "from_name", not_deployed)
    client = ModalMedGemma()
    assert client.available() is False
    with pytest.raises(BackendUnavailable):
        client.generate("system", "prompt")
