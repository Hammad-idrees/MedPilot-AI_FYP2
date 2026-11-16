import pytest
from fastapi.testclient import TestClient

import app as service

KEY = "test-engine-key-0123456789abcdef"
FEATURES = {"features": {"age": 50, "glucose": 110, "bmi": 27}}


@pytest.fixture()
def client(engine, diagnosis_engine):
    service.app.state.engine = engine
    service.app.state.diagnosis = diagnosis_engine
    return TestClient(service.app)


@pytest.fixture()
def keyed(monkeypatch):
    monkeypatch.setenv("ENGINE_API_KEY", KEY)


def test_without_a_configured_key_the_service_stays_open_for_local_development(client, monkeypatch):
    monkeypatch.delenv("ENGINE_API_KEY", raising=False)
    assert client.post("/predict/risk", json=FEATURES).status_code == 200


@pytest.mark.parametrize("method,path", [("post", "/predict/risk"), ("get", "/risk/cards"), ("post", "/predict"),
                                         ("post", "/predict/diagnosis"), ("get", "/diagnosis/card")])
def test_protected_routes_refuse_a_missing_key(client, keyed, method, path):
    response = getattr(client, method)(path, **({"json": FEATURES} if method == "post" else {}))
    assert response.status_code == 401
    assert "engine key" in response.json()["detail"].lower()


@pytest.mark.parametrize("header", ["", "wrong", KEY[:-1], KEY + "x", KEY.upper()])
def test_protected_routes_refuse_a_wrong_key(client, keyed, header):
    assert client.post("/predict/risk", json=FEATURES, headers={"X-Engine-Key": header}).status_code == 401


def test_the_right_key_is_accepted(client, keyed):
    headers = {"X-Engine-Key": KEY}
    assert client.post("/predict/risk", json=FEATURES, headers=headers).status_code == 200
    assert client.get("/risk/cards", headers=headers).status_code == 200
    assert client.post("/predict/diagnosis", json={"symptoms": ["fever", "cough"]}, headers=headers).status_code == 200
    assert client.get("/diagnosis/card", headers=headers).status_code == 200


def test_health_stays_open_so_container_healthchecks_work(client, keyed):
    assert client.get("/health").status_code == 200


def test_a_refused_request_does_not_run_the_model(client, keyed, monkeypatch):
    def boom(*_args, **_kwargs):
        raise AssertionError("the model must not run for an unauthenticated request")

    monkeypatch.setattr(service.app.state.engine, "assess", boom)
    assert client.post("/predict/risk", json=FEATURES).status_code == 401


def test_a_key_with_non_ascii_characters_is_refused_not_a_server_error(client, keyed):
    response = client.post("/predict/risk", json=FEATURES, headers={"X-Engine-Key": bytes([0x63, 0x61, 0x66, 0xE9, 0xFF])})
    assert response.status_code == 401
