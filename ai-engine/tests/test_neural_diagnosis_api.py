"""POST /predict/neural-diagnosis: real saved artifacts (neural_diagnosis/checkpoints/net*.pt + serving.json, produced by
`python -m neural_diagnosis.train` and `python -m neural_diagnosis.calibrate`); 503, key-header and validation paths
that do not need them always run."""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

import app as service
from neural_diagnosis import api
from neural_diagnosis.serving_io import CKPT
from neural_diagnosis.service import NeuralDiagnosisService

HAVE_ARTIFACTS = (CKPT / "serving.json").exists() and bool(list(CKPT.glob("net*.pt")))
needs_artifacts = pytest.mark.skipif(not HAVE_ARTIFACTS, reason="neural diagnosis artifacts not produced")
URL = "/predict/neural-diagnosis"
FEVER = "E_91"
BASE = {"age": 34, "sex": "F", "initialComplaint": FEVER}


@pytest.fixture()
def client(monkeypatch):
    monkeypatch.delenv("ENGINE_API_KEY", raising=False)
    return TestClient(service.app)


@pytest.fixture(scope="module")
def real():
    return NeuralDiagnosisService()


@pytest.fixture()
def real_client(client, real, monkeypatch):
    monkeypatch.setattr(api, "_service", real)
    return client


def test_503_when_artifacts_are_missing(client, monkeypatch, tmp_path):
    monkeypatch.setattr(api, "_service", NeuralDiagnosisService(tmp_path))
    response = client.post(URL, json=BASE)
    assert response.status_code == 503
    assert "neural_diagnosis.calibrate" in response.json()["detail"]
    assert client.get(URL + "/status").status_code == 503


def test_503_when_serving_file_is_corrupt(client, monkeypatch, tmp_path):
    (tmp_path / "net0.pt").write_bytes(b"x")
    (tmp_path / "serving.json").write_text("{not json", encoding="utf-8")
    monkeypatch.setattr(api, "_service", NeuralDiagnosisService(tmp_path))
    assert client.post(URL, json=BASE).status_code == 503


def test_engine_key_is_enforced(client, monkeypatch, tmp_path):
    monkeypatch.setattr(api, "_service", NeuralDiagnosisService(tmp_path))
    monkeypatch.setenv("ENGINE_API_KEY", "secret-key")
    assert client.post(URL, json=BASE).status_code == 401
    assert client.post(URL, json=BASE, headers={"X-Engine-Key": "wrong"}).status_code == 401
    assert client.post(URL, json=BASE, headers={"X-Engine-Key": "secret-key"}).status_code == 503  # past auth, no artifacts
    assert client.get(URL + "/status").status_code == 401


@pytest.mark.parametrize("patch", [
    {"name": "Ali Khan"}, {"cnic": "12345-1234567-1"}, {"phone": "0300"}, {"dateOfBirth": "1990-01-01"}, {"recordId": "r1"},
    {"age": -1}, {"age": 200}, {"age": "x"}, {"sex": "other"}, {"initialComplaint": ""}, {"initialComplaint": "E 91; drop"},
    {"answers": {"E_91": "maybe"}}, {"answers": {"bad code!": True}},
])
def test_validation_refuses_identifiers_and_bad_input(client, patch):
    assert client.post(URL, json={**BASE, **patch}).status_code == 422


def test_missing_required_fields_are_refused(client):
    assert client.post(URL, json={"age": 30}).status_code == 422


@needs_artifacts
def test_unknown_evidence_code_is_422(real_client):
    assert real_client.post(URL, json={**BASE, "initialComplaint": "E_9999"}).status_code == 422
    assert real_client.post(URL, json={**BASE, "answers": {"E_9999": True}}).status_code == 422


@needs_artifacts
def test_response_shape_and_probabilities(real_client):
    body = real_client.post(URL, json=BASE).json()
    probs = body["probabilities"]
    assert len(probs["all"]) == 49 and abs(sum(probs["all"].values()) - 1.0) < 1e-3
    assert len(probs["top"]) == 5 and probs["top"][0]["probability"] >= probs["top"][1]["probability"]
    diff = body["differential"]
    assert diff["alpha"] == 0.10 and diff["size"] == len(diff["list"]) >= 1
    # the class-conditional list can omit the top-1 disease (only an EMPTY list gets it added); it is never empty
    assert all(0 <= d["probability"] <= 1 for d in diff["list"])
    assert body["ensembleDisagreement"] >= 0
    assert body["stopReason"] in {"confident", "question_limit", "continue"}


@needs_artifacts
def test_next_question_is_unasked_and_has_text(real_client):
    body = real_client.post(URL, json=BASE).json()
    assert body["stopReason"] == "continue"
    nxt = body["nextQuestion"]
    assert nxt["code"] != FEVER and nxt["question"] and nxt["method"] == "greedy_expected_information_gain"
    again = real_client.post(URL, json={**BASE, "answers": {nxt["code"]: False}}).json()
    assert again["questionsAnswered"] == 1
    if again["nextQuestion"]:
        assert again["nextQuestion"]["code"] not in {FEVER, nxt["code"]}


@needs_artifacts
def test_interview_converges_and_stops_on_confidence(real_client):
    """Answer 'no' to every suggested question; the stopping rule must end the interview (confidence or budget)."""
    answers = {}
    for _ in range(35):
        body = real_client.post(URL, json={**BASE, "answers": answers}).json()
        if body["nextQuestion"] is None:
            break
        answers[body["nextQuestion"]["code"]] = False
    assert body["nextQuestion"] is None and body["stopReason"] in {"confident", "question_limit"}
    assert len(answers) <= 30


@needs_artifacts
def test_stopping_rule_ignores_conformal_thresholds(real, real_client):
    """Changing every threshold changes the differential list but never the next question or stop reason."""
    real._load()
    before = real_client.post(URL, json=BASE).json()
    saved = real._cfg["thresholds"]
    try:
        real._cfg["thresholds"] = [None] * len(saved)  # every disease always listed
        after = real_client.post(URL, json=BASE).json()
    finally:
        real._cfg["thresholds"] = saved
    assert after["differential"]["size"] == 49 and before["differential"]["size"] < 49
    assert after["nextQuestion"] == before["nextQuestion"] and after["stopReason"] == before["stopReason"]


@needs_artifacts
def test_status_reports_the_loaded_model(real_client):
    info = real_client.get(URL + "/status").json()
    assert info["diseases"] == 49 and info["networks"] >= 1 and info["alpha"] == 0.10
