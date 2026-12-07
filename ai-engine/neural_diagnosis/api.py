"""FastAPI router: POST /predict/neural-diagnosis (de-identified: age, sex, evidence codes only)."""
from __future__ import annotations

from typing import Annotated, Callable

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from .service import ArtifactsMissing, InvalidState, NeuralDiagnosisService

_service = NeuralDiagnosisService()

Code = Annotated[str, Field(min_length=1, max_length=60, pattern=r"^[A-Za-z0-9_@]+$")]


class NeuralDiagnosisRequest(BaseModel):
    """extra='forbid': a name, CNIC, phone, date of birth or record id is refused (422), not silently ignored."""
    model_config = ConfigDict(extra="forbid")
    age: float = Field(ge=0, le=120)
    sex: str = Field(pattern=r"^(?i:m|f|male|female)$")
    initialComplaint: Code
    answers: dict[Code, bool] = Field(default_factory=dict, max_length=60)


def get_service() -> NeuralDiagnosisService:
    return _service


def make_router(auth: Callable) -> APIRouter:
    router = APIRouter()

    @router.post("/predict/neural-diagnosis", dependencies=[Depends(auth)])
    def predict_neural_diagnosis(request: NeuralDiagnosisRequest) -> dict:
        try:
            return get_service().predict(request.age, request.sex, request.initialComplaint, request.answers)
        except ArtifactsMissing as error:
            raise HTTPException(status_code=503, detail=str(error)) from error
        except InvalidState as error:
            raise HTTPException(status_code=422, detail=str(error)) from error

    @router.get("/predict/neural-diagnosis/status", dependencies=[Depends(auth)])
    def neural_diagnosis_status() -> dict:
        service = get_service()
        if not service.ready:
            raise HTTPException(status_code=503, detail=service.error)
        return service.info()

    return router
