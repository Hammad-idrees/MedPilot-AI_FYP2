"""FastAPI router: POST /predict/neural-risk (de-identified measurements only)."""
from __future__ import annotations

from typing import Callable

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from .service import ArtifactsMissing, NeuralRiskService

_service = NeuralRiskService()


class NeuralRiskRequest(BaseModel):
    """All measurements optional (units: mmHg, mg/dL, mmol/L, g/dL, %, kg/m2, mg/g). Unknown fields, such as a name,
    CNIC, phone, date of birth or record id, are refused with 422."""
    model_config = ConfigDict(extra="forbid")
    age: float | None = Field(default=None, ge=18, le=110)
    sex: str | None = Field(default=None, pattern=r"^(?i:m|f|male|female)$")
    bmi: float | None = Field(default=None, ge=10, le=80)
    systolicBp: float | None = Field(default=None, ge=60, le=260)
    diastolicBp: float | None = Field(default=None, ge=30, le=160)
    totalCholesterol: float | None = Field(default=None, ge=60, le=700)
    hdl: float | None = Field(default=None, ge=10, le=200)
    hba1c: float | None = Field(default=None, ge=3, le=20)
    fastingGlucose: float | None = Field(default=None, ge=30, le=800)
    serumGlucose: float | None = Field(default=None, ge=30, le=800)
    creatinine: float | None = Field(default=None, ge=0.2, le=20)
    urea: float | None = Field(default=None, ge=1, le=400)
    sodium: float | None = Field(default=None, ge=100, le=180)
    potassium: float | None = Field(default=None, ge=1.5, le=9)
    hemoglobin: float | None = Field(default=None, ge=3, le=22)
    acr: float | None = Field(default=None, ge=0, le=10000)


def get_service() -> NeuralRiskService:
    return _service


def make_router(auth: Callable) -> APIRouter:
    router = APIRouter()

    @router.post("/predict/neural-risk", dependencies=[Depends(auth)])
    def predict_neural_risk(request: NeuralRiskRequest) -> dict:
        values = request.model_dump()
        sex = values.pop("sex")
        values["male"] = None if sex is None else float(sex.upper().startswith("M"))
        try:
            return get_service().predict(values)
        except ArtifactsMissing as error:
            raise HTTPException(status_code=503, detail=str(error)) from error

    return router
