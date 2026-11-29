"""The OCR service takes uploaded patient lab reports, so its two working endpoints need the shared secret.

The heavy OCR engine is never loaded here: PaddleOCR is replaced by a stub, and PyMuPDF only when it is not installed.
"""
import sys
import types

import pytest
from fastapi.testclient import TestClient

try:  # pragma: no cover - depends on the machine
    import pymupdf  # noqa: F401
except ModuleNotFoundError:  # pragma: no cover
    sys.modules["pymupdf"] = types.ModuleType("pymupdf")

import app as service  # noqa: E402

KEY = "test-ocr-key-0123456789abcdef"
ROWS = {"rows": [], "sex": "MALE"}


@pytest.fixture()
def client(monkeypatch):
    monkeypatch.setattr(service, "get_ocr", lambda: object())
    monkeypatch.setenv("VISION_ENABLED", "false")
    with TestClient(service.app) as test_client:
        yield test_client


@pytest.fixture()
def keyed(monkeypatch):
    monkeypatch.setenv("OCR_API_KEY", KEY)


def test_without_a_configured_key_the_service_stays_open_for_local_development(client, monkeypatch):
    monkeypatch.delenv("OCR_API_KEY", raising=False)
    assert client.post("/evaluate", json=ROWS).status_code == 200


@pytest.mark.parametrize("path,kwargs", [("/evaluate", {"json": ROWS}), ("/extract", {"files": {"file": ("r.png", b"x", "image/png")}})])
def test_working_endpoints_refuse_a_missing_key(client, keyed, path, kwargs):
    response = client.post(path, **kwargs)
    assert response.status_code == 401
    assert "key" in response.json()["detail"].lower()


@pytest.mark.parametrize("header", ["", "wrong", KEY[:-1], KEY + "x", KEY.upper()])
def test_a_wrong_key_is_refused(client, keyed, header):
    assert client.post("/evaluate", json=ROWS, headers={"X-OCR-Key": header}).status_code == 401


def test_the_right_key_is_accepted(client, keyed):
    assert client.post("/evaluate", json=ROWS, headers={"X-OCR-Key": KEY}).status_code == 200


def test_health_stays_open_for_container_health_checks(client, keyed):
    assert client.get("/health").status_code == 200


def test_a_refused_upload_is_never_read(client, keyed, monkeypatch):
    def boom(*_args, **_kwargs):
        raise AssertionError("an unauthenticated upload must not be processed")

    monkeypatch.setattr(service, "parse_report", boom)
    response = client.post("/extract", files={"file": ("r.png", b"x", "image/png")})
    assert response.status_code == 401


def test_a_non_ascii_key_is_refused_not_a_server_error(client, keyed):
    response = client.post("/evaluate", json=ROWS, headers={"X-OCR-Key": bytes([0x63, 0x61, 0x66, 0xE9, 0xFF])})
    assert response.status_code == 401
