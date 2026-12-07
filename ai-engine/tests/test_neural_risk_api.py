"""POST /predict/neural-risk: real saved artifacts (neural_risk/artifacts, produced by `python -m neural_risk.export`);
the 503, key-header and validation paths do not need them."""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

import app as service
from neural_risk import api
from neural_risk.service import ARTIFACTS, NeuralRiskService

HAVE_ARTIFACTS = (ARTIFACTS / "risk_model.pt").exists() and (ARTIFACTS / "serving.json").exists()
needs_artifacts = pytest.mark.skipif(not HAVE_ARTIFACTS, reason="neural risk artifacts not produced")
URL = "/predict/neural-risk"
FULL = {"age": 62, "sex": "male", "bmi": 31, "systolicBp": 148, "diastolicBp": 90, "totalCholesterol": 230, "hdl": 38,
        "hba1c": 6.9, "fastingGlucose": 130, "serumGlucose": 128, "creatinine": 1.3, "urea": 22, "sodium": 139, "potassium": 4.4,
        "hemoglobin": 13.5, "acr": 45}


@pytest.fixture()
def client(monkeypatch):
    monkeypatch.delenv("ENGINE_API_KEY", raising=False)
    return TestClient(service.app)


def test_503_when_artifacts_are_missing(client, monkeypatch, tmp_path):
    monkeypatch.setattr(api, "_service", NeuralRiskService(tmp_path))
    response = client.post(URL, json={})
    assert response.status_code == 503
    assert "neural_risk.export" in response.json()["detail"]


def test_503_when_artifacts_are_corrupt(client, monkeypatch, tmp_path):
    (tmp_path / "risk_model.pt").write_bytes(b"not a checkpoint")
    (tmp_path / "serving.json").write_text("{}", encoding="utf-8")
    monkeypatch.setattr(api, "_service", NeuralRiskService(tmp_path))
    assert client.post(URL, json={}).status_code == 503


def test_engine_key_is_enforced(client, monkeypatch):
    monkeypatch.setenv("ENGINE_API_KEY", "secret-key")
    assert client.post(URL, json={}).status_code == 401
    assert client.post(URL, json={}, headers={"X-Engine-Key": "wrong"}).status_code == 401
    assert client.post(URL, json={}, headers={"X-Engine-Key": "secret-key"}).status_code != 401


@pytest.mark.parametrize("body", [
    {"name": "Ali Khan"}, {"cnic": "12345-1234567-1"}, {"phone": "0300"}, {"dateOfBirth": "1980-01-01"}, {"recordId": "abc"},
    {"age": 5}, {"age": "old"}, {"sex": "unknown"}, {"systolicBp": 900}, {"hba1c": -1}, {"bmi": "x"},
])
def test_validation_refuses_identifiers_and_out_of_range(client, body):
    assert client.post(URL, json=body).status_code == 422


@needs_artifacts
def test_full_request_returns_three_heads_and_the_statement(client):
    body = client.post(URL, json=FULL).json()
    assert set(body["heads"]) == {"diabetes", "heart", "kidney"}
    for head in body["heads"].values():
        assert 0.0 <= head["probability"] <= 1.0
        assert set(head["conformalSet"]) <= {"present", "absent"}
        assert head["inputsImputed"] == []
    assert "PREVALENT" in body["statement"] and "not a diagnosis" in body["statement"]


@needs_artifacts
def test_every_measurement_is_optional_and_missing_ones_are_reported(client):
    body = client.post(URL, json={}).json()
    assert body["heads"]["heart"]["inputsUsed"] == []
    assert "age" in body["heads"]["heart"]["inputsImputed"]
    partial = client.post(URL, json={"age": 70}).json()
    assert "age" in partial["heads"]["heart"]["inputsUsed"]


@needs_artifacts
def test_leakage_exclusions_hold(client):
    """Diabetes must not read glucose/HbA1c, kidney must not read creatinine/ACR/urea (as in training)."""
    person = {"age": 55, "sex": "female"}
    base = client.post(URL, json=person).json()["heads"]
    glucose = client.post(URL, json={**person, "hba1c": 12, "fastingGlucose": 400, "serumGlucose": 400}).json()["heads"]
    renal = client.post(URL, json={**person, "creatinine": 8, "acr": 3000, "urea": 200}).json()["heads"]
    assert glucose["diabetes"]["probability"] == base["diabetes"]["probability"]
    assert renal["kidney"]["probability"] == base["kidney"]["probability"]
    assert glucose["kidney"]["probability"] != base["kidney"]["probability"]  # the other heads do read them
    high = {"diabetes": glucose["diabetes"], "kidney": renal["kidney"]}
    assert "hba1c" not in high["diabetes"]["inputsUsed"]
    assert "creatinine" not in high["kidney"]["inputsUsed"]


@needs_artifacts
def test_monotone_in_age_for_every_head(client):
    probabilities = [[client.post(URL, json={"age": a, "sex": "male", "systolicBp": 130, "bmi": 28}).json()["heads"][h]["probability"]
                      for a in (25, 45, 65, 85)] for h in ("diabetes", "heart", "kidney")]
    for series in probabilities:
        assert all(later >= earlier - 1e-9 for earlier, later in zip(series, series[1:]))


@needs_artifacts
def test_hdl_is_protective_for_heart(client):
    low = client.post(URL, json={"age": 60, "hdl": 30}).json()["heads"]["heart"]["probability"]
    high = client.post(URL, json={"age": 60, "hdl": 90}).json()["heads"]["heart"]["probability"]
    assert high <= low + 1e-9
