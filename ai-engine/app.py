"""MedPilot AI engine.

Serves the locally trained risk models (POST /predict/risk), the statistical diagnosis model
(POST /predict/diagnosis, v1) and Diagnosis 2.0 (POST /v2/predict/diagnosis, POST /v2/diagnosis/review). `/predict` below is only a stand-in for the older external diagnosis service
so the stack can boot without it (see README.md).
"""
import hmac
import logging
import os
from pathlib import Path
from contextlib import asynccontextmanager
from typing import Any

from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

from diagnosis_engine.predict import DiagnosisEngine
from diagnosis_v2.service import DiagnosisV2Service
from rag import config as rag_config
from rag.answer import build_answer
from rag.corrective import CorrectiveRetriever
from rag.retriever import RetrievalUnavailable, Retriever
from rag.verify import NLIModel, verify_claims
from neural_diagnosis.api import get_service as neural_diagnosis_service, make_router as neural_diagnosis_router
from neural_risk.api import get_service as neural_risk_service, make_router as neural_risk_router
from risk_engine.predict import RiskEngine


logger = logging.getLogger("medpilot.engine")


@asynccontextmanager
async def lifespan(app: FastAPI):
    try:
        app.state.engine = RiskEngine()
    except Exception as error:  # stale or broken risk artifacts must not take diagnosis down with them
        logger.warning("Risk models could not be loaded (%s: %s); risk endpoints are off. Retrain with training/train.py.",
                       type(error).__name__, error)
        app.state.engine = RiskEngine(model_dir=Path(os.devnull) / "no-risk-models")
    app.state.diagnosis = DiagnosisEngine()
    app.state.diagnosis_v2 = DiagnosisV2Service()  # loads the trained v2 models; the reviewer loads on first review
    # cheap: the literature library and its encoders are loaded on the first search, not here
    app.state.rag = Retriever()
    app.state.corrective = CorrectiveRetriever(app.state.rag)
    app.state.nli = NLIModel()  # sentence verification model, also loaded on first use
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
app.include_router(neural_diagnosis_router(require_engine_key))  # POST /predict/neural-diagnosis (lazy artifacts, 503 if absent)
app.include_router(neural_risk_router(require_engine_key))  # POST /predict/neural-risk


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


class DiagnosisV2Request(DiagnosisRequest):
    """De-identified: age, sex and the month of the visit are the only context; no names or record numbers."""
    age: float | None = Field(default=None, ge=0, le=120)
    sex: str | None = Field(default=None, max_length=10)
    month: int | None = Field(default=None, ge=1, le=12)
    # follow-up answers: symptom id -> present (yes) or absent (no)
    answers: dict[str, bool] = Field(default_factory=dict, max_length=40)


class LiteratureSearchRequest(BaseModel):
    query: str = Field(min_length=rag_config.QUERY_MIN_CHARS, max_length=rag_config.QUERY_MAX_CHARS)
    k: int = Field(default=rag_config.DEFAULT_TOP_K, ge=1, le=rag_config.MAX_TOP_K)


class LiteratureRetrieveRequest(LiteratureSearchRequest):
    # PubMed receives only a rewritten keyword query with identifiers removed; the backend can still switch it off
    allowPubmed: bool = True


class VerifyClaim(BaseModel):
    text: str = Field(min_length=1, max_length=1000)
    citations: list[int] = Field(default_factory=list, max_length=10)


class VerifyPassage(BaseModel):
    id: str = Field(max_length=200)
    text: str = Field(min_length=1, max_length=6000)


class VerifySource(BaseModel):
    n: int = Field(ge=1, le=100)
    passages: list[VerifyPassage] = Field(min_length=1, max_length=rag_config.MAX_PASSAGES_PER_DOCUMENT)


class VerifyRequest(BaseModel):
    claims: list[VerifyClaim] = Field(min_length=1, max_length=rag_config.MAX_CLAIMS)
    sources: list[VerifySource] = Field(max_length=rag_config.MAX_SOURCES)


def _rag() -> Retriever | None:
    return getattr(app.state, "rag", None)


def _v2() -> DiagnosisV2Service | None:
    return getattr(app.state, "diagnosis_v2", None)


def _v2_args(request: DiagnosisV2Request) -> dict:
    return {"symptoms": [s[:300] for s in request.symptoms if isinstance(s, str) and s.strip()],
            "vitals": request.vitals.model_dump(exclude_none=True) if request.vitals else None,
            "labs": [lab.model_dump() for lab in request.labs], "age": request.age, "sex": request.sex,
            "month": request.month, "answers": {k[:40]: v for k, v in request.answers.items()}}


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
        "diagnosisV2": {"ready": _v2().ready, "version": _v2().version} if _v2() else None,
        # research models; reported, but never make the engine "degraded" (their routes answer 503 when the saved files are missing)
        "neuralModels": {"diagnosis": {"ready": neural_diagnosis_service().ready}, "risk": {"ready": neural_risk_service().ready}},
        # optional feature: reported, but never makes the engine "degraded"
        "literatureRag": {"built": _rag().built, "loaded": _rag().loaded} if _rag() else None,
    }


@app.get("/rag/status", dependencies=[Depends(require_engine_key)])
def rag_status() -> dict:
    retriever = _rag()
    if retriever is None:
        raise HTTPException(status_code=503, detail="Literature retrieval is not initialised.")
    return retriever.status()


@app.post("/rag/search", dependencies=[Depends(require_engine_key)])
def rag_search(request: LiteratureSearchRequest) -> dict:
    """The closest passages of the literature library to a question: plain retrieval, no grading (the baseline)."""
    retriever = _rag()
    if retriever is None:
        raise HTTPException(status_code=503, detail="Literature retrieval is not initialised.")
    try:
        return retriever.search(request.query, request.k)
    except RetrievalUnavailable as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


@app.post("/rag/retrieve", dependencies=[Depends(require_engine_key)])
def rag_retrieve(request: LiteratureRetrieveRequest) -> dict:
    """Corrective retrieval: library passages graded by relevance, with a live PubMed search when they are not good
    enough. Returns the decision, why, every search sent to PubMed, and the passing passages grouped by document."""
    corrective: CorrectiveRetriever | None = getattr(app.state, "corrective", None)
    if corrective is None:
        raise HTTPException(status_code=503, detail="Literature retrieval is not initialised.")
    try:
        return corrective.retrieve(request.query, request.k, allow_external=request.allowPubmed)
    except RetrievalUnavailable as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


@app.post("/rag/answer", dependencies=[Depends(require_engine_key)])
def rag_answer(request: LiteratureRetrieveRequest) -> dict:
    """Corrective retrieval plus a cited extractive answer (sentences quoted from the relevant sources), or a
    reasoned decline when nothing relevant was found. The backend may replace the summary with a verified one
    written by Claude from the same numbered sources."""
    corrective: CorrectiveRetriever | None = getattr(app.state, "corrective", None)
    if corrective is None:
        raise HTTPException(status_code=503, detail="Literature retrieval is not initialised.")
    try:
        retrieval = corrective.retrieve(request.query, request.k, allow_external=request.allowPubmed)
        return build_answer(request.query, retrieval, corrective.grader)
    except RetrievalUnavailable as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


@app.post("/rag/verify", dependencies=[Depends(require_engine_key)])
def rag_verify(request: VerifyRequest) -> dict:
    """Checks each sentence of a generated summary against the sources it cites (numbers, then entailment)."""
    nli: NLIModel | None = getattr(app.state, "nli", None)
    if nli is None:
        raise HTTPException(status_code=503, detail="Sentence verification is not initialised.")
    claims = [c.model_dump() for c in request.claims]
    sources = [s.model_dump() for s in request.sources]
    try:
        return {"verdicts": verify_claims(claims, sources, nli), "model": nli.model_name,
                "thresholds": {"entailment": rag_config.NLI_ENTAILMENT, "contradiction": rag_config.NLI_CONTRADICTION}}
    except ImportError as error:
        raise HTTPException(status_code=503, detail="RAG dependencies are not installed.") from error


@app.post("/predict/diagnosis", dependencies=[Depends(require_engine_key)])
def predict_diagnosis(request: DiagnosisRequest) -> dict:
    diagnosis: DiagnosisEngine = app.state.diagnosis
    if not diagnosis.ready:
        raise HTTPException(status_code=503, detail="The diagnosis model is not loaded. Run training/train_diagnosis.py first.")
    symptoms = [s[:300] for s in request.symptoms if isinstance(s, str) and s.strip()]
    vitals = request.vitals.model_dump(exclude_none=True) if request.vitals else None
    labs = [lab.model_dump() for lab in request.labs]
    return diagnosis.predict(symptoms, vitals, labs)


@app.post("/v2/predict/diagnosis", dependencies=[Depends(require_engine_key)])
def predict_diagnosis_v2(request: DiagnosisV2Request) -> dict:
    """Diagnosis 2.0: the v1 answer shape plus the answer set, next question, don't-miss list and model agreement."""
    service = _v2()
    if service is None or not service.ready:
        raise HTTPException(status_code=503, detail=(service.error if service else None) or "Diagnosis 2.0 is not loaded.")
    return service.predict(**_v2_args(request))


@app.post("/v2/diagnosis/review", dependencies=[Depends(require_engine_key)])
def diagnosis_review_v2(request: DiagnosisV2Request) -> dict:
    """The evidence-grounded review (StatPearls + MedGemma + sentence verification). Slow; run on demand only.
    Never changes the probabilities. 503 when Diagnosis 2.0 is not loaded; the review itself reports a missing
    language model or library in its own fields rather than failing."""
    service = _v2()
    if service is None or not service.ready:
        raise HTTPException(status_code=503, detail=(service.error if service else None) or "Diagnosis 2.0 is not loaded.")
    return service.review(**_v2_args(request))


@app.get("/v2/diagnosis/review/status", dependencies=[Depends(require_engine_key)])
def diagnosis_review_status_v2() -> dict:
    service = _v2()
    if service is None or not service.ready:
        raise HTTPException(status_code=503, detail="Diagnosis 2.0 is not loaded.")
    return service.review_status()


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
