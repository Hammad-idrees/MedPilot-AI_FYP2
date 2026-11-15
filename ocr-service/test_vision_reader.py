import json
import socket
from unittest.mock import patch

import pytest
from PIL import Image

from vision_reader import VisionReaderError, _NoRedirectHandler, read_report


def ollama_response(rows=None):
    content = json.dumps({
        "rows": rows or [{
            "testName": "Hemoglobin",
            "value": "7.4",
            "unit": "g/dL",
            "referenceRange": "12.0-16.0",
        }],
        "metadata": {"reportType": "", "labName": "", "labDate": "", "referringPhysician": ""},
    })
    return json.dumps({"message": {"content": content}}).encode()


class FakeResponse:
    def __init__(self, body):
        self.body = body

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def read(self, _limit):
        return self.body


def install_opener(monkeypatch, open_request):
    class FakeOpener:
        def open(self, request, timeout):
            return open_request(request, timeout)

    monkeypatch.setattr("urllib.request.build_opener", lambda *_handlers: FakeOpener())


def test_reads_with_the_configured_local_model_and_rederives_flags(monkeypatch):
    monkeypatch.setenv("VISION_URL", "http://127.0.0.1:11434")
    monkeypatch.setenv("VISION_MODEL", "qwen2.5vl:3b")
    captured = {}

    def open_request(request, timeout):
        captured["request"] = request
        captured["timeout"] = timeout
        return FakeResponse(ollama_response())

    install_opener(monkeypatch, open_request)
    report = read_report([Image.new("RGB", (20, 20))], "MALE")

    payload = json.loads(captured["request"].data)
    assert captured["request"].full_url == "http://127.0.0.1:11434/api/chat"
    assert captured["timeout"] == 240
    assert payload["model"] == "qwen2.5vl:3b"
    assert payload["keep_alive"] == "0"
    assert report["visionModel"] == "qwen2.5vl:3b"
    assert report["rows"][0]["status"] == "low"
    assert report["rows"][0]["confidence"] is None
    assert report["rows"][0]["source"] == "vision"


def test_rejects_non_local_vision_urls_before_making_a_request(monkeypatch):
    monkeypatch.setenv("VISION_URL", "https://example.com")
    with pytest.raises(VisionReaderError, match="non_local_url"):
        read_report([Image.new("RGB", (20, 20))])


@pytest.mark.parametrize("value", ["1e5", "nan", "inf"])
def test_rejects_malformed_numeric_values_from_the_model(monkeypatch, value):
    install_opener(monkeypatch, lambda *_args, **_kwargs: FakeResponse(ollama_response([{
        "testName": "Hemoglobin", "value": value, "unit": "g/dL", "referenceRange": "",
    }])))
    with pytest.raises(VisionReaderError, match="invalid_output"):
        read_report([Image.new("RGB", (20, 20))])


def test_converts_local_ollama_timeouts_to_a_fallback_error(monkeypatch):
    install_opener(monkeypatch, lambda *_args, **_kwargs: (_ for _ in ()).throw(socket.timeout()))
    with pytest.raises(VisionReaderError, match="timeout"):
        read_report([Image.new("RGB", (20, 20))])


def test_refuses_redirects_from_the_local_model_server():
    with pytest.raises(VisionReaderError, match="redirect_not_allowed"):
        _NoRedirectHandler().redirect_request(None, None, 302, "Found", {}, "http://example.com")


def test_can_disable_vision_without_contacting_ollama(monkeypatch):
    monkeypatch.setenv("VISION_ENABLED", "false")
    with patch("urllib.request.build_opener") as build_opener:
        with pytest.raises(VisionReaderError, match="disabled"):
            read_report([Image.new("RGB", (20, 20))])
    build_opener.assert_not_called()
