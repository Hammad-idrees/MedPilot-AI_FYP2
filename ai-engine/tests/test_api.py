import pytest
from fastapi.testclient import TestClient

import app as service
from risk_engine.predict import RiskEngine


@pytest.fixture()
def client(engine, diagnosis_engine):
    service.app.state.engine = engine
    service.app.state.diagnosis = diagnosis_engine
    return TestClient(service.app)


def test_health_lists_loaded_models(client):
    body = client.get("/health").json()
    assert body["status"] == "ok"
    assert body["riskModels"] == ["diabetes", "heart", "kidney"]
    assert body["riskCrossChecks"] == ["diabetes", "heart", "kidney"]
    assert body["diagnosisModel"]["ready"] is True and body["diagnosisModel"]["version"]


def test_predict_diagnosis(client):
    response = client.post("/predict/diagnosis", json={
        "symptoms": ["high fever", "pain behind the eyes", "joint pain", "rash"],
        "vitals": {"temperatureC": 39.4, "spo2": 98},
        "labs": [{"code": "PLT", "name": "Platelets", "value": 70, "unit": "x10^3/uL", "daysAgo": 0},
                 {"code": "TSH", "name": "TSH", "value": 2, "unit": "mIU/L", "daysAgo": 0}],
    })
    assert response.status_code == 200
    body = response.json()
    assert body["top"][0]["disease"] == "dengue"
    assert [u["code"] for u in body["evidence"]["used"]] == ["PLT", "SPO2"]
    assert [n["code"] for n in body["evidence"]["notUsed"]] == ["TSH"]


@pytest.mark.parametrize("payload", [
    {"symptoms": "fever"},
    {"symptoms": ["fever"] * 61},
    {"symptoms": ["fever"], "vitals": {"temperatureC": 80}},
    {"symptoms": ["fever"], "labs": [{"code": "PLT", "value": 1}] * 301},
])
def test_predict_diagnosis_validates_its_input(client, payload):
    assert client.post("/predict/diagnosis", json=payload).status_code == 422


def test_diagnosis_card_is_published(client):
    card = client.get("/diagnosis/card").json()
    assert card["selected_model"]["description"] and card["evaluation"]["nested_cv"]


def test_diagnosis_endpoints_without_a_model_are_503(engine, tmp_path):
    from diagnosis_engine.predict import DiagnosisEngine

    service.app.state.engine = engine
    service.app.state.diagnosis = DiagnosisEngine(tmp_path)
    client = TestClient(service.app)
    assert client.post("/predict/diagnosis", json={"symptoms": ["fever", "cough"]}).status_code == 503
    assert client.get("/diagnosis/card").status_code == 503
    assert client.get("/health").json()["status"] == "degraded"


def test_predict_risk_returns_scores_and_explanations(client):
    response = client.post("/predict/risk", json={"features": {"age": 58, "sex": "MALE", "glucose": 160, "bmi": 33, "diastolicBp": 92, "creatinine": 1.6, "hemoglobin": 11}})
    assert response.status_code == 200
    body = response.json()
    assert body["modelVersion"]
    diabetes = next(r for r in body["results"] if r["condition"] == "diabetes")
    assert diabetes["status"] == "ok" and diabetes["drivers"] and "prevalence" in diabetes
    assert diabetes["model"]["caveat"]
    assert diabetes["probabilityInterval"]["low"] <= diabetes["probability"] <= diabetes["probabilityInterval"]["high"]
    assert diabetes["imputedInputs"] == [] or all({"feature", "label", "estimate"} <= set(i) for i in diabetes["imputedInputs"])
    assert diabetes["crossCheck"]["status"] in ("ok", "insufficient_data")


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


def test_health_is_degraded_when_a_model_is_missing(model_dir, tmp_path, diagnosis_engine):
    import shutil

    shutil.copy(model_dir / "diabetes.joblib", tmp_path / "diabetes.joblib")
    service.app.state.engine = RiskEngine(tmp_path)
    service.app.state.diagnosis = diagnosis_engine
    body = TestClient(service.app).get("/health").json()
    assert body["status"] == "degraded"
    assert body["missingModels"] == ["heart", "kidney"]


def test_model_cards_are_published(client):
    cards = client.get("/risk/cards").json()
    assert set(cards) == {"diabetes", "heart", "kidney"} and cards["kidney"]["cross_validation"]
    assert cards["diabetes"]["crossCheck"]["provenance"]["source"].startswith("CDC") and cards["diabetes"]["externalValidation"]


def test_no_models_is_a_503_and_health_is_degraded(tmp_path, diagnosis_engine):
    service.app.state.engine = RiskEngine(tmp_path)
    service.app.state.diagnosis = diagnosis_engine
    client = TestClient(service.app)
    assert client.get("/health").json()["status"] == "degraded"
    assert client.post("/predict/risk", json={"features": {"age": 40}}).status_code == 503


def test_stub_diagnosis_contract_is_kept(client):
    assert client.post("/predict", json={}).json()["differentials"] == []
