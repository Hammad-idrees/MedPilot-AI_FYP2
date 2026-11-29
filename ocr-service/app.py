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
from plausibility import score_row
from reading_compare import compare_readings
from vision_reader import VisionReaderError, read_report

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
        if os.getenv("PADDLEOCR_ENABLED", "true").strip().lower() in {"0", "false", "no", "off"}:
            raise RuntimeError("PaddleOCR is disabled by configuration")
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
    logger.info(
        "OCR readers configured: vision=%s paddle=%s cross_check=%s",
        os.getenv("VISION_ENABLED", "true"),
        os.getenv("PADDLEOCR_ENABLED", "true"),
        os.getenv("OCR_CROSSCHECK_ENABLED", "false"),
    )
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


def _render(page, dpi):
    pix = page.get_pixmap(dpi=dpi)
    arr = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, pix.n)
    return cv2.cvtColor(arr, cv2.COLOR_RGBA2BGR if pix.n == 4 else cv2.COLOR_RGB2BGR)


@app.get("/health")
def health():
    return {
        "status": "ok",
        "engine": "qwen-vision-primary",
        "visionEnabled": os.getenv("VISION_ENABLED", "true").strip().lower() not in {"0", "false", "no", "off"},
        "paddleEnabled": os.getenv("PADDLEOCR_ENABLED", "true").strip().lower() not in {"0", "false", "no", "off"},
        "crossCheckEnabled": os.getenv("OCR_CROSSCHECK_ENABLED", "false").strip().lower() in {"1", "true", "yes", "on"},
        "paddleLoaded": _ocr is not None,
    }


def _paddle_enabled():
    return os.getenv("PADDLEOCR_ENABLED", "true").strip().lower() not in {"0", "false", "no", "off"}


def _cross_check_enabled():
    return os.getenv("OCR_CROSSCHECK_ENABLED", "false").strip().lower() in {"1", "true", "yes", "on"}


def _pdf_pages(data):
    """Keep embedded PDF text; render only scanned pages for the selected image reader."""
    try:
        doc = pymupdf.open(stream=data, filetype="pdf")
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Could not open PDF: {exc}") from exc

    pages = []
    with doc:
        total = doc.page_count
        if total == 0:
            raise HTTPException(status_code=400, detail="PDF contains no pages.")
        for page in itertools.islice(doc, MAX_PDF_PAGES):
            text_words = page.get_text("words")
            alnum = sum(1 for word in text_words if any(char.isalnum() for char in word[4]))
            if alnum >= 10:
                words = [
                    {"text": word[4], "conf": 1.0, "box": [[word[0], word[1]], [word[2], word[1]], [word[2], word[3]], [word[0], word[3]]]}
                    for word in text_words
                ]
                pages.append({"source": "pdf-text", "words": words})
            else:
                dpi = clamp_dpi(page.rect.width, page.rect.height, PDF_RENDER_DPI, MAX_PIXELS)
                pages.append({"source": "scan", "image": _render(page, dpi)})
    return pages, total


def _paddle_read(images, sex):
    pages = []
    for image in images:
        words, _prepared = _ocr_image(image)
        pages.append(words)
    report = parse_report(pages, sex)
    for row in report["rows"]:
        row["source"] = "ocr"
    return report


def _merge_metadata(*metadata_items):
    result = {"reportType": None, "labName": None, "labDate": None, "referringPhysician": None}
    for metadata in metadata_items:
        result.update({key: value for key, value in (metadata or {}).items() if value})
    return result


def _run_scan(data, is_pdf, sex):
    """The blocking part of /extract. It runs in a worker thread, one scan at a time."""
    global _waiting
    _ocr_lock.acquire()
    with _state_lock:
        _waiting -= 1
    try:
        if is_pdf:
            page_inputs, total = _pdf_pages(data)
        else:
            img = cv2.imdecode(np.frombuffer(data, dtype=np.uint8), cv2.IMREAD_COLOR)
            if img is None:
                raise HTTPException(status_code=400, detail="Unsupported or corrupted image. Upload a JPG, PNG, WEBP or PDF.")
            page_inputs, total = [{"source": "scan", "image": img}], 1

        text_pages = [page["words"] for page in page_inputs if page["source"] == "pdf-text"]
        scan_images = [page["image"] for page in page_inputs if page["source"] == "scan"]
        text_report = parse_report(text_pages, sex) if text_pages else {
            "metadata": {}, "confidence": 0.0, "rows": [], "rawText": "",
        }
        source_parts = ["pdf-text"] if text_pages else []
        engine_parts = ["pdf-text"] if text_pages else []
        rows = [{**row, "source": "pdf-text"} for row in text_report["rows"]]
        metadata = text_report["metadata"]
        raw_text = text_report["rawText"]
        vision_model = None
        fallback_reason = None
        cross_check_status = None
        cross_check_reason = None

        if scan_images:
            vision = None
            try:
                vision = read_report([_to_pil_image(image) for image in scan_images], sex)
            except VisionReaderError as exc:
                fallback_reason = exc.reason
                logger.warning("vision reader unavailable; trying PaddleOCR fallback (reason=%s)", exc.reason)
            except Exception:
                fallback_reason = "internal_error"
                logger.exception("vision reader failed; trying PaddleOCR fallback")

            if vision is not None:
                vision_model = vision["visionModel"]
                metadata = _merge_metadata(metadata, vision["metadata"])
                vision_rows = vision["rows"]
                source_parts.append("vision")
                engine_parts.append("vision")
                if _cross_check_enabled():
                    try:
                        ocr_report = _paddle_read(scan_images, sex)
                        rows.extend(compare_readings(vision_rows, ocr_report["rows"], checked=True))
                        metadata = _merge_metadata(metadata, ocr_report["metadata"])
                        raw_text = "\n".join(filter(None, (raw_text, ocr_report["rawText"])))
                        source_parts.append("ocr")
                        cross_check_status = "completed"
                    except Exception:
                        cross_check_status = "unavailable"
                        cross_check_reason = "paddle_unavailable"
                        logger.exception("PaddleOCR cross-check failed; keeping validated vision rows")
                        rows.extend(compare_readings(vision_rows, [], checked=False))
                else:
                    cross_check_status = "disabled"
                    rows.extend(compare_readings(vision_rows, [], checked=False))
            else:
                if not _paddle_enabled():
                    logger.error("both vision OCR and PaddleOCR fallback are unavailable")
                    raise HTTPException(
                        status_code=503,
                        detail="The vision reader is unavailable and the PaddleOCR fallback is disabled.",
                    )
                try:
                    ocr_report = _paddle_read(scan_images, sex)
                except Exception as exc:
                    logger.exception("PaddleOCR fallback failed after the vision reader was unavailable")
                    raise HTTPException(
                        status_code=503,
                        detail="The vision reader failed and the PaddleOCR fallback could not read this report.",
                    ) from exc
                rows.extend(ocr_report["rows"])
                metadata = _merge_metadata(metadata, ocr_report["metadata"])
                raw_text = "\n".join(filter(None, (raw_text, ocr_report["rawText"])))
                source_parts.append("ocr")
                engine_parts.append("paddleocr")

        rows = [score_row(row) for row in rows]
        source = source_parts[0] if len(set(source_parts)) == 1 else "mixed"
        engine = engine_parts[-1] if len(set(engine_parts)) == 1 else "mixed"
        confidence_values = [row["confidence"] for row in rows if row.get("confidence") is not None]
        confidence = sum(confidence_values) / len(confidence_values) if confidence_values else None
        return {
            "pages": len(page_inputs),
            "pagesTotal": total,
            "truncated": total > len(page_inputs),
            "source": source,
            "engine": engine,
            "visionModel": vision_model,
            "fallbackReason": fallback_reason,
            "crossCheckStatus": cross_check_status,
            "crossCheckReason": cross_check_reason,
            "metadata": metadata,
            "confidence": round(confidence, 1) if confidence is not None else None,
            "rows": rows,
            "rawText": raw_text,
        }
    finally:
        _ocr_lock.release()


@app.post("/extract", dependencies=[Depends(require_service_key)])
async def extract(file: UploadFile = File(...), sex: Optional[str] = Form(None)):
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
    report = await asyncio.to_thread(_run_scan, data, is_pdf, _normalize_sex(sex))

    # The filename is deliberately not logged: it can carry a patient's name.
    logger.info("extract: size=%d bytes pages=%d/%d rows=%d confidence=%.1f source=%s engine=%s",
                len(data), report["pages"], report["pagesTotal"], len(report["rows"]), report["confidence"], report["source"], report["engine"])
    return report


def _to_pil_image(image):
    if image.ndim == 2:
        return Image.fromarray(image)
    if image.shape[2] == 4:
        return Image.fromarray(cv2.cvtColor(image, cv2.COLOR_BGRA2RGBA))
    return Image.fromarray(cv2.cvtColor(image, cv2.COLOR_BGR2RGB))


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
    source: Optional[str] = None
    crossCheck: Optional[str] = None
    ocrValue: Optional[str] = None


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
