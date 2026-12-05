"""Phase 8: the Diagnosis 2.0 endpoints. Uses the trained v2 artifacts in models/diagnosis_v2 (skipped when they are
missing; never trains here) and a fake language model and library for the review (no Modal, no downloads)."""
from __future__ import annotations

import json

import pytest
from fastapi.testclient import TestClient

import app as service
from diagnosis_v2.models.train_core import MODEL_DIR

pytestmark = pytest.mark.skipif(not (MODEL_DIR / "ensemble.joblib").exists(), reason="Diagnosis 2.0 models not trained")

DENGUE = {"symptoms": ["high fever", "rash", "joint pain"], "vitals": {"temperatureC": 39.2},
          "labs": [{"code": "PLT", "name": "Platelets", "value": 62, "unit": "x10^3/uL", "daysAgo": 0}],
          "age": 25, "sex": "FEMALE", "month": 8}


@pytest.fixture(scope="module")
def v2():
    from diagnosis_v2.service import DiagnosisV2Service

    return DiagnosisV2Service()


@pytest.fixture()
def client(v2):
    service.app.state.diagnosis_v2 = v2
    return TestClient(service.app)


def test_v2_keeps_the_v1_shape_and_adds_its_fields(client):
    body = client.post("/v2/predict/diagnosis", json=DENGUE).json()
    assert body["engine"] == "v2" and body["status"] == "ok" and body["top"][0]["disease"] == "dengue"
    for key in ("probabilities", "top", "symptoms", "evidence", "diseasesCovered", "modelVersion"):   # v1 fields
        assert key in body
    assert len(body["diseasesCovered"]) == 30
    top = body["top"][0]
    assert top["symptomFactors"] and {"symptom", "effect", "oddsRatio"} <= set(top["symptomFactors"][0])
    assert any(f["name"] == "Platelets" for f in top["evidenceFactors"])
    assert any(f["name"] == "Age, sex and season" for f in top["evidenceFactors"])
    assert body["answerSet"]["diseases"][0]["id"] == "dengue" and body["answerSet"]["coverage"] == 0.9
    assert {d["id"] for d in body["dontMiss"]} >= {"malaria"}
    assert body["agreement"] is not None and len(body["modelOutputs"]) == 3


def test_v2_next_question_and_answers(client):
    first = client.post("/v2/predict/diagnosis", json={"symptoms": ["fever", "headache"], "age": 30, "month": 8}).json()
    assert first["status"] == "uncertain" and first["nextQuestion"]["text"].startswith("Does the patient have")
    q = first["nextQuestion"]["symptom"]
    second = client.post("/v2/predict/diagnosis", json={"symptoms": ["fever", "headache"], "age": 30, "month": 8,
                                                        "answers": {q: True}}).json()
    assert {"id": q, "label": second["symptoms"]["fromAnswers"][0]["label"], "present": True} in second["symptoms"]["fromAnswers"]
    assert second["probabilities"] != first["probabilities"]


def test_v2_insufficient_and_validation(client):
    body = client.post("/v2/predict/diagnosis", json={"symptoms": ["kuch ajeeb sa"]}).json()
    assert body["status"] == "insufficient_symptoms" and body["top"] == [] and body["answerSet"] is None
    assert client.post("/v2/predict/diagnosis", json={"symptoms": ["fever"], "month": 13}).status_code == 422
    assert client.post("/v2/predict/diagnosis", json={"symptoms": ["fever"], "age": 300}).status_code == 422


def test_v2_review_with_a_fake_model(client, v2, monkeypatch):
    from diagnosis_v2.adapters.core import attach_llm, build_core_pipeline
    from diagnosis_v2.llm.base import Completion
    from diagnosis_v2.llm.evidence import EvidenceFinder

    text = "Dengue presents with high fever, severe headache and a rash. The NS1 antigen test confirms early infection."

    class Library:
        def retrieve(self, query, k=5, allow_external=True):
            return {"documents": [{"title": "Dengue Fever", "url": "https://x", "grade": "relevant",
                                   "passages": [{"id": "d#0", "text": text}]}]}

    class NLI:
        def predict(self, pairs):
            return [{"entailment": 0.9 if h.split(":")[-1].strip().lower().rstrip(".") in p.lower() or h.lower().rstrip(".") in p.lower()
                     else 0.1, "contradiction": 0.0} for p, h in pairs]

    class Model:
        name, model_id, size = "fake", "fake", "4b"

        def generate(self, system, prompt, max_tokens=512, temperature=0.0):
            answer = {"diseases": [{"id": "dengue", "supports": ["skin_rash"], "against": [],
                                    "claims": [{"text": "Dengue presents with high fever, severe headache and a rash.", "cite": [1]}]}],
                      "objections": [], "dont_miss": [], "tests": []}
            return Completion(text=json.dumps(answer), backend="fake", model="fake", seconds=0.1)

    monkeypatch.setattr(v2, "_review_pipeline", attach_llm(build_core_pipeline(), backend=Model(),
                                                           finder=EvidenceFinder(Library()), nli=NLI()))
    body = client.post("/v2/diagnosis/review", json={**DENGUE, "symptoms": ["fever", "rash"]}).json()
    assert body["reviewed"] is True and body["diagnosis"]["engine"] == "v2"
    review = body["review"]
    assert review["evidence"] is True and review["citations"][0]["title"] == "Dengue Fever"
    assert review["claims"][0]["text"].startswith("Dengue presents") and "[1]" in review["text"]

    confident = client.post("/v2/diagnosis/review", json=DENGUE).json()       # confident and safe: nothing to review
    assert confident["reviewed"] is False and confident["reason"]
