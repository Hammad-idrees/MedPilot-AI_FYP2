"""/health reports whether the two neural models loaded, without turning the engine 'degraded' by itself."""
from fastapi.testclient import TestClient

import app as engine_app


def test_health_reports_neural_models_loaded():
    with TestClient(engine_app.app) as client:
        body = client.get("/health").json()
    assert body["neuralModels"] == {"diagnosis": {"ready": True}, "risk": {"ready": True}}


def test_health_reports_a_missing_neural_model(monkeypatch):
    class Missing:
        ready = False

    monkeypatch.setattr(engine_app, "neural_risk_service", lambda: Missing())
    with TestClient(engine_app.app) as client:
        body = client.get("/health").json()
    assert body["neuralModels"]["risk"] == {"ready": False}
    assert body["neuralModels"]["diagnosis"] == {"ready": True}
