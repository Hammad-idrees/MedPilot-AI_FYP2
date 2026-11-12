"""MedPilot chest X-ray screening service (Module 6: highlight suspected abnormalities).

POST /heatmap takes one image and returns the model's score for each finding plus a Grad-CAM overlay for one of them.
It is an aid next to the written findings from the external MedGemma service, never a diagnosis.
"""
import asyncio
import logging
import os
import time
from contextlib import asynccontextmanager
from typing import Optional

from fastapi import Depends, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import JSONResponse

from auth import require_service_key
from heatmap import DISCLAIMER, ImageRejected, load_image, screen, to_data_url

logger = logging.getLogger("medpilot.xray")

MAX_UPLOAD_BYTES = int(os.getenv("XRAY_MAX_UPLOAD_BYTES", str(15 * 1024 * 1024)))
MULTIPART_OVERHEAD = 64 * 1024  # form boundaries and headers around the file
MAX_WAITING = int(os.getenv("XRAY_MAX_WAITING", "3"))  # scans allowed to queue behind the one being analysed
TOP_SCORES = 6
MIN_KEY_LENGTH = 32


def key_problem() -> Optional[str]:
    """Why the configured key is not good enough, or None. XRAY_ALLOW_NO_KEY=1 is for a developer's own machine."""
    if os.environ.get("XRAY_ALLOW_NO_KEY") == "1":
        return None
    if len(os.environ.get("XRAY_API_KEY", "").strip()) < MIN_KEY_LENGTH:
        return f"XRAY_API_KEY must be set to at least {MIN_KEY_LENGTH} characters (or XRAY_ALLOW_NO_KEY=1 on a developer's machine)"
    return None


@asynccontextmanager
async def lifespan(app: FastAPI):
    problem = key_problem()
    if problem and not getattr(app.state, "allow_missing_key", False):
        raise RuntimeError(problem)
    # A test can put a stand-in model on app.state before the app starts; otherwise the real network is loaded.
    if getattr(app.state, "model", None) is None:
        from xray_model import XrayModel

        app.state.model = XrayModel()
    app.state.slot = asyncio.Semaphore(1)  # one analysis at a time (CPU bound); the rest wait, up to MAX_WAITING
    app.state.waiting = 0
    if not os.environ.get("XRAY_API_KEY"):
        logger.warning("XRAY_API_KEY is not set: the image endpoint is open (XRAY_ALLOW_NO_KEY=1).")
    yield


# No interactive API docs: they list the endpoint to anyone who can reach the port.
app = FastAPI(title="MedPilot X-ray screening", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


@app.middleware("http")
async def refuse_before_reading_the_body(request: Request, call_next):
    """The key and the declared size are checked before the framework starts parsing (and spooling) a multipart upload."""
    if request.method == "POST" and request.url.path == "/heatmap":
        try:
            require_service_key(request.headers.get("x-xray-key"))
        except Exception as error:  # HTTPException from the shared check
            status = getattr(error, "status_code", 401)
            return JSONResponse({"detail": getattr(error, "detail", "Unauthorised")}, status_code=status)
        declared = request.headers.get("content-length")
        if declared is None or not declared.isdigit():
            return JSONResponse({"detail": "A Content-Length is required"}, status_code=411)
        if int(declared) > MAX_UPLOAD_BYTES + MULTIPART_OVERHEAD:
            return JSONResponse({"detail": f"The image is larger than {MAX_UPLOAD_BYTES // (1024 * 1024)} MB"}, status_code=413)
    return await call_next(request)


@app.get("/health")
def health() -> dict:
    model = getattr(app.state, "model", None)
    return {"status": "ok" if model else "loading", "service": "medpilot-xray", "model": getattr(model, "name", None)}


async def read_upload(file: UploadFile) -> bytes:
    """Reads the upload in chunks and stops at the limit (a second layer: the middleware already refused a declared oversize)."""
    chunks, total = [], 0
    while chunk := await file.read(1024 * 1024):
        total += len(chunk)
        if total > MAX_UPLOAD_BYTES:
            raise HTTPException(status_code=413, detail=f"The image is larger than {MAX_UPLOAD_BYTES // (1024 * 1024)} MB")
        chunks.append(chunk)
    if total == 0:
        raise HTTPException(status_code=400, detail="The file is empty")
    return b"".join(chunks)


def analyse(model, data: bytes, finding: Optional[str]):
    image = load_image(data)
    return screen(image, model.pathologies, model.forward, model.cam_for, requested=finding)


@app.post("/heatmap", dependencies=[Depends(require_service_key)])
async def heatmap(file: UploadFile = File(...), finding: Optional[str] = Form(default=None, max_length=60)) -> dict:
    started = time.perf_counter()
    model = app.state.model
    data = await read_upload(file)

    # The network runs on a worker thread so /health and other requests are not stalled behind it, one scan at a time,
    # and a pile-up is refused instead of queued without limit.
    if app.state.waiting >= MAX_WAITING:
        raise HTTPException(status_code=503, detail="The service is busy; try again in a moment")
    app.state.waiting += 1
    try:
        async with app.state.slot:
            result = await asyncio.to_thread(analyse, model, data, finding)
    except ImageRejected as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    finally:
        app.state.waiting -= 1

    ranked = sorted(result.scores.items(), key=lambda item: item[1], reverse=True)
    return {
        "success": True,
        "pathology_scores": result.scores,
        "top_findings": [{"finding": name, "score": score} for name, score in ranked[:TOP_SCORES]],
        "target": result.target,
        "heatmap_blank": result.blank,
        "heatmap": to_data_url(result.heatmap_png),
        "model": model.name,
        "disclaimer": DISCLAIMER,
        "elapsedMs": round((time.perf_counter() - started) * 1000),
    }
