"""HTTP behaviour of the service with the OCR engine and PyMuPDF replaced by stubs."""
import io
import logging
import threading
import time
from types import SimpleNamespace

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

import app as service

HEMOGLOBIN_LINE = [
    ([[10, 10], [200, 10], [200, 30], [10, 30]], ("Haemoglobin 13.2 g/dL 12.0 - 16.0", 0.99)),
]


class StubEngine:
    """Stands in for PaddleOCR. `gate` (an Event) makes it block like a slow scan."""

    def __init__(self, lines=HEMOGLOBIN_LINE, gate=None, entered=None):
        self.lines, self.gate, self.entered = lines, gate, entered

    def ocr(self, _img, cls=True):
        if self.entered is not None:
            self.entered.set()
        if self.gate is not None:
            self.gate.wait(timeout=10)
        return [self.lines]


def png_bytes(width=60, height=40):
    ok, buf = cv2.imencode(".png", np.full((height, width, 3), 255, dtype=np.uint8))
    assert ok
    return buf.tobytes()


def upload(client, name="r.png", data=None, content_type="image/png"):
    return client.post("/extract", files={"file": (name, data if data is not None else png_bytes(), content_type)})


@pytest.fixture()
def engine(monkeypatch):
    stub = StubEngine()
    monkeypatch.setattr(service, "get_ocr", lambda: stub)
    monkeypatch.delenv("OCR_API_KEY", raising=False)
    monkeypatch.setenv("VISION_ENABLED", "false")
    monkeypatch.setenv("OCR_CROSSCHECK_ENABLED", "false")
    return stub


@pytest.fixture()
def client(engine):
    pytest.importorskip("httpx")
    with TestClient(service.app) as test_client:
        yield test_client


# ------------------------------------------------------------------ fake PyMuPDF

class FakePage:
    def __init__(self, words=(), width=612, height=792, pixmap_log=None):
        self._words, self.rect = list(words), SimpleNamespace(width=width, height=height)
        self._log = pixmap_log if pixmap_log is not None else []

    def get_text(self, _kind):
        return self._words

    def get_pixmap(self, dpi):
        self._log.append(dpi)
        return SimpleNamespace(samples=bytes(8 * 8 * 3), height=8, width=8, n=3)


class FakeDoc:
    def __init__(self, pages):
        self._pages = pages
        self.page_count = len(pages)

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False

    def __iter__(self):
        return iter(self._pages)

    def __len__(self):
        return len(self._pages)

    def __getitem__(self, i):
        return self._pages[i]

    def load_page(self, i):
        return self._pages[i]


def install_pdf(monkeypatch, pages):
    monkeypatch.setattr(service, "pymupdf", SimpleNamespace(open=lambda **_kw: FakeDoc(pages)))


def text_page():
    words = [(0, 0, 10, 10, f"word{i:03d}x", 0, 0, i) for i in range(12)]
    return FakePage(words)


def pdf_upload(client):
    return client.post("/extract", files={"file": ("r.pdf", b"%PDF-1.4 stub", "application/pdf")})


def test_an_empty_pdf_is_rejected(client, monkeypatch):
    install_pdf(monkeypatch, [])
    response = pdf_upload(client)
    assert response.status_code == 400
    assert response.json()["detail"] == "PDF contains no pages."


# ------------------------------------------------------------------ 4: pixel cap

def test_a_normal_image_is_read(client):
    response = upload(client)
    assert response.status_code == 200
    assert response.json()["rows"][0]["testCode"] == "HGB"


def test_an_image_over_the_pixel_cap_is_refused_before_it_is_decoded(client, monkeypatch):
    monkeypatch.setattr(service, "MAX_PIXELS", 1000)

    def boom(*_a, **_k):
        raise AssertionError("an oversized image must not be decoded")

    monkeypatch.setattr(service.cv2, "imdecode", boom)
    response = upload(client, data=png_bytes(100, 100))
    assert response.status_code == 400
    assert "megapixel" in response.json()["detail"].lower()


def test_the_default_cap_is_forty_megapixels_and_a_real_oversized_png_is_refused(client):
    assert service.MAX_PIXELS == 40_000_000
    buf = io.BytesIO()
    Image.new("1", (7000, 6000)).save(buf, format="PNG")   # 42 MP, tiny on disk
    response = upload(client, data=buf.getvalue())
    assert response.status_code == 400


def test_an_unreadable_image_is_still_a_400(client):
    assert upload(client, data=b"definitely not an image").status_code == 400


def test_clamp_dpi_leaves_a_normal_page_alone():
    assert service.clamp_dpi(612, 792, 220, 40_000_000) == 220


def test_clamp_dpi_shrinks_an_enormous_page_under_the_cap():
    dpi = service.clamp_dpi(14400, 14400, 220, 40_000_000)
    assert 1 <= dpi < 220
    assert (14400 * dpi / 72) * (14400 * dpi / 72) <= 40_000_000


def test_a_scanned_pdf_page_is_rendered_at_a_clamped_dpi(client, monkeypatch):
    monkeypatch.setattr(service, "MAX_PIXELS", 1_000_000)
    log = []
    install_pdf(monkeypatch, [FakePage(width=3000, height=3000, pixmap_log=log)])
    assert pdf_upload(client).status_code == 200
    assert len(log) == 1
    assert (3000 * log[0] / 72) ** 2 <= 1_000_000
    assert log[0] < service.PDF_RENDER_DPI


# ------------------------------------------------------------------ 6: truncated PDFs

def test_a_long_pdf_reports_its_full_page_count_and_that_it_was_cut(client, monkeypatch):
    monkeypatch.setattr(service, "MAX_PDF_PAGES", 5)
    install_pdf(monkeypatch, [text_page() for _ in range(7)])
    body = pdf_upload(client).json()
    assert body["pages"] == 5
    assert body["pagesTotal"] == 7
    assert body["truncated"] is True


def test_a_short_pdf_is_not_marked_truncated(client, monkeypatch):
    install_pdf(monkeypatch, [text_page(), text_page()])
    body = pdf_upload(client).json()
    assert (body["pages"], body["pagesTotal"], body["truncated"]) == (2, 2, False)


def test_a_mixed_pdf_reports_both_the_text_and_vision_readers(client, monkeypatch):
    monkeypatch.setenv("VISION_ENABLED", "true")
    install_pdf(monkeypatch, [text_page(), FakePage()])
    monkeypatch.setattr(service, "read_report", lambda _images, _sex: {
        "visionModel": "configured-local-model",
        "metadata": {},
        "confidence": None,
        "rows": [{
            "testName": "Hemoglobin", "testCode": "HGB", "value": "13.2", "numericValue": 13.2,
            "unit": "g/dL", "referenceRange": "12.0-16.0", "status": "normal", "confidence": None, "source": "vision",
        }],
    })

    body = pdf_upload(client).json()
    assert body["source"] == "mixed"
    assert body["engine"] == "mixed"
    assert body["visionModel"] == "configured-local-model"


def test_an_image_counts_as_one_page_and_is_not_truncated(client):
    body = upload(client).json()
    assert (body["pages"], body["pagesTotal"], body["truncated"]) == (1, 1, False)


def test_vision_is_primary_and_paddle_disagreements_are_reviewable(client, monkeypatch):
    monkeypatch.setenv("VISION_ENABLED", "true")
    monkeypatch.setenv("OCR_CROSSCHECK_ENABLED", "true")
    monkeypatch.setattr(service, "read_report", lambda _images, _sex: {
        "visionModel": "configured-local-model",
        "metadata": {},
        "confidence": None,
        "rows": [{
            "testName": "Hemoglobin", "testCode": "HGB", "value": "13.2", "numericValue": 13.2,
            "unit": "g/dL", "referenceRange": "12.0-16.0", "status": "normal", "confidence": None, "source": "vision",
        }],
    })
    monkeypatch.setattr(service, "_paddle_read", lambda _images, _sex: {
        "metadata": {}, "rawText": "", "rows": [{
            "testName": "Hemoglobin", "testCode": "HGB", "value": "18.2", "numericValue": 18.2,
            "unit": "g/dL", "referenceRange": "12.0-16.0", "status": "high", "confidence": 99, "source": "ocr",
        }],
    })

    response = upload(client)
    body = response.json()
    assert response.status_code == 200
    assert body["engine"] == "vision"
    assert body["visionModel"] == "configured-local-model"
    assert body["crossCheckStatus"] == "completed"
    assert body["rows"][0]["crossCheck"] == "disagree"
    assert body["rows"][0]["ocrValue"] == "18.2"
    assert body["rows"][0]["confidence"] is None


@pytest.mark.parametrize("reason", ["disabled", "timeout", "unavailable", "invalid_output"])
def test_vision_failure_uses_paddle_fallback(client, monkeypatch, reason):
    monkeypatch.setenv("VISION_ENABLED", "true")
    monkeypatch.setenv("OCR_CROSSCHECK_ENABLED", "false")

    def fail(_images, _sex):
        raise service.VisionReaderError(reason)

    monkeypatch.setattr(service, "read_report", fail)
    body = upload(client).json()
    assert body["engine"] == "paddleocr"
    assert body["fallbackReason"] == reason
    assert body["rows"][0]["source"] == "ocr"


def test_vision_failure_is_reported_when_paddle_fallback_is_disabled(client, monkeypatch):
    monkeypatch.setenv("VISION_ENABLED", "true")
    monkeypatch.setenv("PADDLEOCR_ENABLED", "false")
    monkeypatch.setattr(service, "read_report", lambda *_args: (_ for _ in ()).throw(service.VisionReaderError("timeout")))
    response = upload(client)
    assert response.status_code == 503
    assert "fallback is disabled" in response.json()["detail"]


# ------------------------------------------------------------------ 7: logging

def test_the_uploaded_filename_is_not_logged(client, caplog):
    caplog.set_level(logging.DEBUG, logger="uvicorn.error")
    upload(client, name="Ayesha_Khan_CBC_2024.png")
    assert "Ayesha" not in caplog.text
    assert "size=" in caplog.text and "pages=1" in caplog.text


# ------------------------------------------------------------------ 5: the event loop stays free

def start_upload(client, results):
    def run():
        results.append(upload(client))

    thread = threading.Thread(target=run, daemon=True)
    thread.start()
    return thread


def wait_for(predicate, seconds=5):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if predicate():
            return True
        time.sleep(0.01)
    return False


def test_health_and_evaluate_answer_while_a_scan_is_running(monkeypatch):
    monkeypatch.setenv("VISION_ENABLED", "false")
    gate, entered = threading.Event(), threading.Event()
    engine = StubEngine(gate=gate, entered=entered)
    monkeypatch.setattr(service, "get_ocr", lambda: engine)
    monkeypatch.delenv("OCR_API_KEY", raising=False)
    results = []
    with TestClient(service.app) as client:
        thread = start_upload(client, results)
        assert entered.wait(5), "the scan never started"
        started = time.monotonic()
        health = client.get("/health")
        evaluate = client.post("/evaluate", json={"rows": [], "sex": None})
        elapsed = time.monotonic() - started
        gate.set()
        thread.join(10)
    assert health.status_code == 200 and evaluate.status_code == 200
    assert elapsed < 2, f"the service froze for {elapsed:.1f}s during a scan"
    assert results and results[0].status_code == 200


def test_requests_beyond_the_waiting_limit_are_refused_with_503(monkeypatch):
    monkeypatch.setenv("VISION_ENABLED", "false")
    gate, entered = threading.Event(), threading.Event()
    engine = StubEngine(gate=gate, entered=entered)
    monkeypatch.setattr(service, "get_ocr", lambda: engine)
    monkeypatch.setattr(service, "MAX_WAITING", 2)
    monkeypatch.delenv("OCR_API_KEY", raising=False)
    results = []
    with TestClient(service.app) as client:
        threads = [start_upload(client, results)]
        assert entered.wait(5)
        threads += [start_upload(client, results), start_upload(client, results)]
        assert wait_for(lambda: service._waiting == 2), "two requests should be queued behind the running scan"
        refused = upload(client)
        gate.set()
        for thread in threads:
            thread.join(15)
    assert refused.status_code == 503
    assert "retry-after" in {k.lower() for k in refused.headers}
    assert sorted(r.status_code for r in results) == [200, 200, 200]
    assert service._waiting == 0


# ------------------------------------------------------------------ 3: reviewer-edited values

def evaluate(client, value, **extra):
    row = {"testName": "Hemoglobin", "value": value, "unit": "g/dL", "referenceRange": "12.0-16.0", **extra}
    return client.post("/evaluate", json={"rows": [row], "sex": "MALE"})


@pytest.mark.parametrize("value", ["nan", "NaN", "inf", "-inf", "Infinity", "1_000", "1e5", "1" * 400])
def test_evaluate_refuses_values_that_only_look_like_numbers(client, value):
    response = evaluate(client, value)
    assert response.status_code == 422
    detail = response.json()["detail"]
    assert isinstance(detail, str) and "value" in detail.lower()


@pytest.mark.parametrize("value,status", [("13.2", "normal"), ("1,000", "high"), (">100", "high"), ("", "unknown"), ("Negative", "unknown"), ("Not detected", "unknown")])
def test_evaluate_accepts_numbers_blanks_and_plain_words(client, value, status):
    response = evaluate(client, value)
    assert response.status_code == 200
    assert response.json()["rows"][0]["status"] == status


def test_evaluate_returns_the_new_unit_and_qualifier_fields(client):
    row = evaluate(client, ">100", unitSource="catalogue", printedUnit="P/6").json()["rows"][0]
    assert row["qualifier"] == ">"
    assert row["numericValue"] == 100.0
    assert row["unitSource"] == "catalogue"
    assert row["printedUnit"] == "P/6"
    assert row["unitRecognised"] is False


def test_extract_rows_carry_the_new_fields_and_old_ones(client):
    row = upload(client).json()["rows"][0]
    for key in ("rawName", "testCode", "testName", "value", "unit", "referenceRange", "labFlag", "confidence",
                "numericValue", "refLow", "refHigh", "rangeSource", "status",
                "qualifier", "unitSource", "printedUnit", "unitRecognised"):
        assert key in row, key
