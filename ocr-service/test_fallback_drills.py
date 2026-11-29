"""Fallback drills over real HTTP: a tiny local server stands in for Ollama.

Unlike the stubbed tests, these exercise the actual urllib request path in vision_reader.py:
Ollama stopped (connection refused), a forced timeout, and corrupted output.
"""
import json
import socket
import threading
import time
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest
from PIL import Image

from vision_reader import VisionReaderError, read_report

GOOD = {
    "rows": [{"testName": "Hemoglobin", "value": "13.8", "unit": "g/dL", "referenceRange": "13.0 - 17.0"}],
    "metadata": {"reportType": "", "labName": "", "labDate": "", "referringPhysician": ""},
}


def start_server(handler_body, delay=0.0):
    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            self.rfile.read(int(self.headers.get("Content-Length", 0)))
            time.sleep(delay)
            data = handler_body if isinstance(handler_body, bytes) else handler_body.encode()
            try:
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
            except (BrokenPipeError, ConnectionResetError):
                pass

        def log_message(self, *_args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


@pytest.fixture()
def point_at(monkeypatch):
    servers = []

    def _point(server):
        servers.append(server)
        monkeypatch.setenv("VISION_URL", f"http://127.0.0.1:{server.server_port}")

    yield _point
    for server in servers:
        server.shutdown()
        server.server_close()


def image():
    return [Image.new("RGB", (60, 40), "white")]


def test_drill_server_works_end_to_end(point_at):
    point_at(start_server(json.dumps({"message": {"content": json.dumps(GOOD)}})))
    result = read_report(image())
    assert result["rows"][0]["testCode"] and result["rows"][0]["source"] == "vision"


def test_drill_ollama_stopped(monkeypatch):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    monkeypatch.setenv("VISION_URL", f"http://127.0.0.1:{port}")  # nothing listens here
    with pytest.raises(VisionReaderError) as err:
        read_report(image())
    assert err.value.reason == "unavailable"


def test_drill_forced_timeout(point_at, monkeypatch):
    monkeypatch.setenv("VISION_TIMEOUT_SECONDS", "1")
    point_at(start_server(json.dumps({"message": {"content": json.dumps(GOOD)}}), delay=3))
    with pytest.raises(VisionReaderError) as err:
        read_report(image())
    assert err.value.reason == "timeout"


@pytest.mark.parametrize("body", [
    "not json at all",
    json.dumps({"message": {"content": "{broken"}}),
    json.dumps({"message": {"content": json.dumps({"rows": [], "metadata": GOOD["metadata"]})}}),
    json.dumps({"message": {"content": json.dumps({**GOOD, "rows": [{**GOOD["rows"][0], "value": "12..5"}]})}}),
    json.dumps({"message": {"content": json.dumps({**GOOD, "extra": 1})}}),
    json.dumps({"message": {}}),
])
def test_drill_corrupted_output(point_at, body):
    point_at(start_server(body))
    with pytest.raises(VisionReaderError) as err:
        read_report(image())
    assert err.value.reason == "invalid_output"
