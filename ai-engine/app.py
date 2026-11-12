"""MedPilot AI engine.

Serves the locally trained risk models (POST /predict/risk). The diagnosis LLM and the X-ray model
run elsewhere; `/predict` below is only a stand-in that satisfies the contract the backend expects
so the stack can boot without them (see README.md).
"""
import hmac
import logging
import os
from contextlib import asynccontextmanager
from typing import Any

from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

from risk_engine.predict import RiskEngine


logger = logging.getLogger("medpilot.engine")


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.engine = RiskEngine()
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


@app.get("/health")
def health() -> dict:
    engine: RiskEngine = app.state.engine
    return {
        "status": "ok" if engine.models and not engine.missing_models else "degraded",
        "missingModels": engine.missing_models,
        "service": "medpilot-ai-engine",
        "riskModels": sorted(engine.models),
        "riskModelVersion": engine.version,
    }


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
