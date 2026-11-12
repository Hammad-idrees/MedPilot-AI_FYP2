import asyncio
import io
import itertools
import logging
import math
import os
import threading
from contextlib import asynccontextmanager
from typing import List, Optional

import cv2
import numpy as np
import pymupdf
from fastapi import Depends, FastAPI, File, Form, HTTPException, UploadFile
from PIL import Image
from pydantic import BaseModel

from auth import require_service_key
from catalog import canonical_name, match_test
from lab_parser import evaluate_row, parse_report, value_problem
from redact import encode_jpeg, redact_page_image, redact_page_text

logger = logging.getLogger("uvicorn.error")

MAX_FILE_BYTES = 15 * 1024 * 1024
MAX_PDF_PAGES = int(os.getenv("OCR_MAX_PDF_PAGES", "5"))
PDF_RENDER_DPI = int(os.getenv("OCR_PDF_DPI", "220"))
# Detection resolution. Measured on a 1414x2000 CBC scan (CPU, PaddlePaddle 2.6): 1024 reads all 13 results in 6-11 s and needs about 4 GB;
# 1280 read the same rows in 7-11 s but needed 5.6 GB; 1600 needed more than 6 GB and was killed on a 7.5 GB machine. Raise it only for
# very small print, and give the container the memory (OCR_MEM_LIMIT).
DET_LIMIT_SIDE = int(os.getenv("OCR_DET_LIMIT_SIDE", "1024"))
# Largest image (or rendered PDF page) that is decoded, in pixels. A small file can hold a huge picture and decoding it needs
# several bytes per pixel, so the size is read from the file header first.
MAX_PIXELS = int(os.getenv("OCR_MAX_PIXELS", "40000000"))
# One scan runs at a time (the engine needs gigabytes). At most this many more may wait for it; the rest are told to retry later.
MAX_WAITING = int(os.getenv("OCR_MAX_WAITING", "2"))
RETRY_AFTER_SECONDS = "15"

_ocr = None
_ocr_lock = threading.Lock()      # held for the whole of one scan
_state_lock = threading.Lock()    # guards _waiting
_waiting = 0                      # scans admitted but not yet running


def get_ocr():
    global _ocr
    if _ocr is None:
        from paddleocr import PaddleOCR

        _ocr = PaddleOCR(
            use_angle_cls=True,
            lang="en",
            show_log=False,
            det_limit_side_len=DET_LIMIT_SIDE,
            det_limit_type="max",
        )
        logger.info("PaddleOCR engine loaded")
    return _ocr


@asynccontextmanager
async def lifespan(_app):
    # Load (and on first run, download) models at startup instead of on the first upload.
    get_ocr()
    if not os.environ.get("OCR_API_KEY"):
        logger.warning("OCR_API_KEY is not set: /extract and /evaluate are open. Set it before exposing this service beyond localhost.")
    yield


app = FastAPI(title="MedPilot OCR Service", version="1.0.0", lifespan=lifespan)


def _normalize_sex(sex):
    s = (sex or "").strip().upper()
    return s if s in ("MALE", "FEMALE") else None


def _prepare_image(img):
    h, w = img.shape[:2]
    longest = max(h, w)
    if longest < 1200:
        scale = min(3.0, 1600 / longest)
        img = cv2.resize(img, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)
    elif longest > 3500:
        scale = 3500 / longest
        img = cv2.resize(img, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    return img


def clamp_dpi(width_pt, height_pt, dpi, max_pixels):
    """The render resolution for a page of the given size (in points, 72 to the inch) so that it stays under max_pixels."""
    pixels = (width_pt * dpi / 72) * (height_pt * dpi / 72)
    if pixels <= max_pixels:
        return dpi
    # 0.98: the renderer rounds each side up, so leave a little room.
    return max(1, int(dpi * math.sqrt(max_pixels * 0.98 / pixels)))


def _check_image_size(data):
    """Read the dimensions from the file header (no pixel decoding); refuse what is too large or not an image."""
    try:
        with Image.open(io.BytesIO(data)) as probe:
            width, height = probe.size
    except Image.DecompressionBombError as exc:
        raise HTTPException(status_code=400, detail=f"Image is too large; the limit is {MAX_PIXELS / 1e6:.0f} megapixels.") from exc
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Unsupported or corrupted image. Upload a JPG, PNG, WEBP or PDF.") from exc
    if width * height > MAX_PIXELS:
        raise HTTPException(
            status_code=400,
            detail=f"Image is {width * height / 1e6:.0f} megapixels; the limit is {MAX_PIXELS / 1e6:.0f}. Upload a smaller or lower-resolution copy.",
        )


def _ocr_image(img):
    """OCR words, and the prepared image whose pixel coordinates the word boxes use."""
    img = _prepare_image(img)
    result = get_ocr().ocr(img, cls=True)
    words = []
    for box, (text, score) in (result[0] if result and result[0] else []):
        words.append({"text": text, "conf": float(score), "box": [[float(x), float(y)] for x, y in box]})
    return words, img


# Resolution a digital PDF page is drawn at when its image is needed for the AI reader (words are in points).
AI_RENDER_DPI = 144


def _render(page, dpi):
    pix = page.get_pixmap(dpi=dpi)
    arr = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, pix.n)
    return cv2.cvtColor(arr, cv2.COLOR_RGBA2BGR if pix.n == 4 else cv2.COLOR_RGB2BGR)


def _pdf_pages_words(data, want_images=False):
    """Digital PDFs: use the embedded text layer (exact, conf 1.0). Scanned pages: render and OCR.

    Returns (pages, source, total page count, images); only the first MAX_PDF_PAGES pages are read.
    `images` (only when asked for) pairs each page's picture with its words in that picture's pixels."""
    try:
        doc = pymupdf.open(stream=data, filetype="pdf")
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Could not open PDF: {exc}") from exc

    pages, sources, images = [], set(), []
    with doc:
        total = doc.page_count
        for page in itertools.islice(doc, MAX_PDF_PAGES):
            text_words = page.get_text("words")
            alnum = sum(1 for w in text_words if any(c.isalnum() for c in w[4]))
            if alnum >= 10:
                words = [
                    {"text": w[4], "conf": 1.0, "box": [[w[0], w[1]], [w[2], w[1]], [w[2], w[3]], [w[0], w[3]]]}
                    for w in text_words
                ]
                pages.append(words)
                sources.add("pdf-text")
                if want_images:
                    scale = AI_RENDER_DPI / 72
                    scaled = [{**w, "box": [[x * scale, y * scale] for x, y in w["box"]]} for w in words]
                    images.append((_render(page, AI_RENDER_DPI), scaled))
            else:
                dpi = clamp_dpi(page.rect.width, page.rect.height, PDF_RENDER_DPI, MAX_PIXELS)
                words, prepared = _ocr_image(_render(page, dpi))
                pages.append(words)
                sources.add("ocr")
                if want_images:
                    images.append((prepared, words))
    return pages, ("mixed" if len(sources) > 1 else next(iter(sources), "ocr")), total, images


@app.get("/health")
def health():
    return {"status": "ok", "engine": "paddleocr", "engineLoaded": _ocr is not None}


AI_MODES = ("text", "vision")


def _ai_input(mode, pages, images):
    """What the backend may send to its AI reader: the results table with every patient detail removed.

    text   the table's text lines
    vision the same lines, plus a picture of each page with everything outside the table blacked out
    `found` is false when no results table could be located, and then nothing is released."""
    lines = [line for words in pages for line in redact_page_text(words)]
    out = {"mode": mode, "found": bool(lines), "text": "\n".join(lines), "pages": []}
    if mode == "vision" and lines:
        for img, words in images:
            redacted = redact_page_image(img, words)
            encoded = encode_jpeg(redacted) if redacted is not None else None
            if encoded:
                out["pages"].append({"mediaType": "image/jpeg", "data": encoded})
        out["found"] = bool(out["pages"])
    return out


def _run_scan(data, is_pdf, sex, ai=None):
    """The blocking part of /extract. It runs in a worker thread, one scan at a time."""
    global _waiting
    _ocr_lock.acquire()
    with _state_lock:
        _waiting -= 1
    try:
        if is_pdf:
            pages, source, total, images = _pdf_pages_words(data, want_images=ai == "vision")
        else:
            img = cv2.imdecode(np.frombuffer(data, dtype=np.uint8), cv2.IMREAD_COLOR)
            if img is None:
                raise HTTPException(status_code=400, detail="Unsupported or corrupted image. Upload a JPG, PNG, WEBP or PDF.")
            words, prepared = _ocr_image(img)
            pages, source, total, images = [words], "ocr", 1, [(prepared, words)]
    finally:
        _ocr_lock.release()
    report = parse_report(pages, sex)
    if ai in AI_MODES:
        report["aiInput"] = _ai_input(ai, pages, images)
    return pages, source, total, report


@app.post("/extract", dependencies=[Depends(require_service_key)])
async def extract(file: UploadFile = File(...), sex: Optional[str] = Form(None), ai: Optional[str] = Form(None)):
    global _waiting
    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="Uploaded file is empty")
    if len(data) > MAX_FILE_BYTES:
        raise HTTPException(status_code=413, detail="File exceeds 15 MB")

    is_pdf = (file.content_type == "application/pdf") or (file.filename or "").lower().endswith(".pdf") or data[:4] == b"%PDF"
    if not is_pdf:
        _check_image_size(data)

    with _state_lock:
        if _ocr_lock.locked() and _waiting >= MAX_WAITING:
            raise HTTPException(
                status_code=503,
                detail="The OCR service is busy with other reports. Try again shortly.",
                headers={"Retry-After": RETRY_AFTER_SECONDS},
            )
        _waiting += 1
    # The scan is CPU-bound: run it off the event loop so /health and /evaluate stay responsive while it works.
    ai_mode = ai if ai in AI_MODES else None
    pages, source, total, report = await asyncio.to_thread(_run_scan, data, is_pdf, _normalize_sex(sex), ai_mode)

    # The filename is deliberately not logged: it can carry a patient's name.
    logger.info("extract: size=%d bytes pages=%d/%d rows=%d confidence=%.1f source=%s",
                len(data), len(pages), total, len(report["rows"]), report["confidence"], source)
    return {**report, "pages": len(pages), "pagesTotal": total, "truncated": total > len(pages), "source": source}


class EvaluateRow(BaseModel):
    testName: str
    value: str = ""
    unit: Optional[str] = ""
    referenceRange: Optional[str] = ""
    labFlag: Optional[str] = None
    confidence: Optional[float] = None
    qualifier: Optional[str] = None
    unitSource: Optional[str] = None
    printedUnit: Optional[str] = None
    unitRecognised: Optional[bool] = None


class EvaluateRequest(BaseModel):
    rows: List[EvaluateRow]
    sex: Optional[str] = None


@app.post("/evaluate", dependencies=[Depends(require_service_key)])
def evaluate(req: EvaluateRequest):
    """Re-derive codes, ranges and flags for reviewer-edited rows (single source of truth for flagging)."""
    for index, r in enumerate(req.rows):
        if value_problem(r.value):
            raise HTTPException(
                status_code=422,
                detail=f"Row {index + 1} has a value that is not a valid number. Use digits only, for example 13.2 or >100.",
            )
    sex = _normalize_sex(req.sex)
    out = []
    for r in req.rows:
        row = r.model_dump()
        code = match_test(row["testName"])
        row["testCode"] = code
        if code:
            row["testName"] = canonical_name(code)
        out.append(evaluate_row(row, sex))
    return {"rows": out}
