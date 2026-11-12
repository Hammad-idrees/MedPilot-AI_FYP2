import pytest
from fastapi.testclient import TestClient

import app as service
from risk_engine.predict import RiskEngine


@pytest.fixture()
def client(engine):
    service.app.state.engine = engine
    return TestClient(service.app)


def test_health_lists_loaded_models(client):
    body = client.get("/health").json()
    assert body["status"] == "ok"
    assert body["riskModels"] == ["diabetes", "heart", "kidney"]


def test_predict_risk_returns_scores_and_explanations(client):
    response = client.post("/predict/risk", json={"features": {"age": 58, "sex": "MALE", "glucose": 160, "bmi": 33, "diastolicBp": 92, "creatinine": 1.6, "hemoglobin": 11}})
    assert response.status_code == 200
    body = response.json()
    assert body["modelVersion"]
    diabetes = next(r for r in body["results"] if r["condition"] == "diabetes")
    assert diabetes["status"] == "ok" and diabetes["drivers"] and "prevalence" in diabetes
    assert diabetes["model"]["caveat"]


def test_unknown_fields_are_ignored_and_reported(client):
    body = client.post("/predict/risk", json={"features": {"age": 40, "glucose": 100, "bmi": 25, "surprise": 1}}).json()
    assert body["ignoredFields"] == ["surprise"]


@pytest.mark.parametrize("features", [{"age": 3}, {"glucose": "high"}, {"sex": "X"}, {"creatinine": 500}])
def test_invalid_values_are_a_422_with_a_reason(client, features):
    response = client.post("/predict/risk", json={"features": features})
    assert response.status_code == 422 and response.json()["detail"]


def test_body_must_be_an_object(client):
    assert client.post("/predict/risk", json={"features": [1, 2]}).status_code == 422
    assert client.post("/predict/risk", content="not json", headers={"Content-Type": "application/json"}).status_code == 422


def test_an_oversized_features_object_is_a_422(client):
    features = {f"field{i}": i for i in range(100)}
    assert client.post("/predict/risk", json={"features": features}).status_code == 422


def test_a_huge_integer_is_a_422_not_a_crash(client):
    response = client.post("/predict/risk", content='{"features": {"age": ' + "9" * 400 + "}}", headers={"Content-Type": "application/json"})
    assert response.status_code == 422


def test_health_is_degraded_when_a_model_is_missing(model_dir, tmp_path):
    import shutil

    shutil.copy(model_dir / "diabetes.joblib", tmp_path / "diabetes.joblib")
    service.app.state.engine = RiskEngine(tmp_path)
    body = TestClient(service.app).get("/health").json()
    assert body["status"] == "degraded"
    assert body["missingModels"] == ["heart", "kidney"]


def test_model_cards_are_published(client):
    cards = client.get("/risk/cards").json()
    assert set(cards) == {"diabetes", "heart", "kidney"} and cards["kidney"]["cross_validation"]


def test_no_models_is_a_503_and_health_is_degraded(tmp_path):
    service.app.state.engine = RiskEngine(tmp_path)
    client = TestClient(service.app)
    assert client.get("/health").json()["status"] == "degraded"
    assert client.post("/predict/risk", json={"features": {"age": 40}}).status_code == 503


def test_stub_diagnosis_contract_is_kept(client):
    assert client.post("/predict", json={}).json()["differentials"] == []
