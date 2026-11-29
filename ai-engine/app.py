"""MedPilot AI engine.

Serves the locally trained risk models (POST /predict/risk) and the statistical diagnosis model
(POST /predict/diagnosis). `/predict` below is only a stand-in for the older external diagnosis service
so the stack can boot without it (see README.md).
"""
import hmac
import logging
import os
from contextlib import asynccontextmanager
from typing import Any

from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

from diagnosis_engine.predict import DiagnosisEngine
from risk_engine.predict import RiskEngine


logger = logging.getLogger("medpilot.engine")


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.engine = RiskEngine()
    app.state.diagnosis = DiagnosisEngine()
    if not os.environ.get("ENGINE_API_KEY"):
        logger.warning("ENGINE_API_KEY is not set: the scoring endpoints are open. Set it before exposing this service beyond localhost.")
    yield


def require_engine_key(x_engine_key: str | None = Header(default=None)) -> None:
    """Shared-secret check for the scoring endpoints.

    The key is read on every request. When ENGINE_API_KEY is not set the service stays open, which is only
    acceptable on a developer's machine. Compared in constant time and as bytes, so a header with unusual
    characters is refused rather than raising.
    """
    expected = os.environ.get("ENGINE_API_KEY", "")
    if not expected:
        return
    supplied = (x_engine_key or "").encode("utf-8", errors="replace")
    if not hmac.compare_digest(supplied, expected.encode("utf-8")):
        raise HTTPException(status_code=401, detail="Missing or invalid engine key")


app = FastAPI(title="MedPilot AI Engine", lifespan=lifespan)


class RiskRequest(BaseModel):
    features: dict[str, Any] = Field(default_factory=dict, max_length=64)


class LabValue(BaseModel):
    code: str | None = Field(default=None, max_length=40)
    name: str | None = Field(default=None, max_length=120)
    value: float | str | None = None
    unit: str | None = Field(default=None, max_length=40)
    daysAgo: float | None = Field(default=None, ge=0, le=36500)


class DiagnosisVitals(BaseModel):
    temperatureC: float | None = Field(default=None, ge=25, le=45)
    heartRate: float | None = Field(default=None, ge=20, le=250)
    respiratoryRate: float | None = Field(default=None, ge=4, le=80)
    spo2: float | None = Field(default=None, ge=40, le=100)
    systolicBp: float | None = Field(default=None, ge=40, le=300)
    daysAgo: float | None = Field(default=None, ge=0, le=36500)


class DiagnosisRequest(BaseModel):
    symptoms: list[str] = Field(default_factory=list, max_length=60)
    vitals: DiagnosisVitals | None = None
    labs: list[LabValue] = Field(default_factory=list, max_length=300)


@app.get("/health")
def health() -> dict:
    engine: RiskEngine = app.state.engine
    diagnosis: DiagnosisEngine = app.state.diagnosis
    return {
        "status": "ok" if engine.models and not engine.missing_models and diagnosis.ready else "degraded",
        "missingModels": engine.missing_models + ([] if diagnosis.ready else ["diagnosis"]),
        "service": "medpilot-ai-engine",
        "riskModels": sorted(engine.models),
        "riskCrossChecks": sorted(engine.cross_checks),
        "riskModelVersion": engine.version,
        "diagnosisModel": {"ready": diagnosis.ready, "version": diagnosis.version},
    }


@app.post("/predict/diagnosis", dependencies=[Depends(require_engine_key)])
def predict_diagnosis(request: DiagnosisRequest) -> dict:
    diagnosis: DiagnosisEngine = app.state.diagnosis
    if not diagnosis.ready:
        raise HTTPException(status_code=503, detail="The diagnosis model is not loaded. Run training/train_diagnosis.py first.")
    symptoms = [s[:300] for s in request.symptoms if isinstance(s, str) and s.strip()]
    vitals = request.vitals.model_dump(exclude_none=True) if request.vitals else None
    labs = [lab.model_dump() for lab in request.labs]
    return diagnosis.predict(symptoms, vitals, labs)


@app.get("/diagnosis/card", dependencies=[Depends(require_engine_key)])
def diagnosis_card() -> dict:
    diagnosis: DiagnosisEngine = app.state.diagnosis
    if not diagnosis.ready:
        raise HTTPException(status_code=503, detail="The diagnosis model is not loaded.")
    return diagnosis.card()


@app.get("/risk/cards", dependencies=[Depends(require_engine_key)])
def model_cards() -> dict:
    return app.state.engine.cards()


@app.post("/predict/risk", dependencies=[Depends(require_engine_key)])
def predict_risk(request: RiskRequest) -> dict:
    engine: RiskEngine = app.state.engine
    if not engine.models:
        raise HTTPException(status_code=503, detail="No risk models are loaded. Run training/train.py first.")
    try:
        return engine.assess(request.features)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


@app.post("/predict", dependencies=[Depends(require_engine_key)])
def predict_stub(payload: dict) -> dict:
    return {
        "differentials": [],
        "explanation": "Diagnosis model is not part of this service; this is a stand-in response.",
    }
