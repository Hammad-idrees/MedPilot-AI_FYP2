import io

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

import app as service

PATHOLOGIES = ["Atelectasis", "Effusion", "Pneumonia", "Cardiomegaly", "Nodule", "Mass", "Hernia", "Fracture"]


class FakeModel:
    name = "stand-in network"
    pathologies = PATHOLOGIES

    def forward(self, x):
        return np.array([0.1, 0.2, 0.8, 0.3, 0.05, 0.4, 0.01, 0.02], dtype=np.float32), np.zeros(8)

    def cam_for(self, x, index):
        cam = np.zeros((7, 7), dtype=np.float32)
        cam[3, 3] = 1.0
        return cam


@pytest.fixture()
def client(monkeypatch):
    monkeypatch.delenv("XRAY_API_KEY", raising=False)
    service.app.state.model = FakeModel()
    service.app.state.allow_missing_key = True
    with TestClient(service.app) as test_client:
        yield test_client
    service.app.state.model = None
    service.app.state.allow_missing_key = False


def image_file(size=(320, 320), fmt="PNG"):
    out = io.BytesIO()
    Image.new("L", size, 120).save(out, format=fmt)
    return out.getvalue()


def post(client, content, name="scan.png", type_="image/png", **extra):
    return client.post("/heatmap", files={"file": (name, content, type_)}, **extra)


def test_health_is_open_and_names_the_model(client, monkeypatch):
    monkeypatch.setenv("XRAY_API_KEY", "secret")
    body = client.get("/health").json()
    assert body["status"] == "ok" and body["model"] == "stand-in network"


def test_returns_scores_ranking_overlay_and_disclaimer(client):
    response = post(client, image_file())
    assert response.status_code == 200
    body = response.json()
    assert body["success"] is True
    assert body["pathology_scores"]["Pneumonia"] == 0.8
    assert body["target"] == "Pneumonia"
    assert [item["finding"] for item in body["top_findings"]][:3] == ["Pneumonia", "Mass", "Cardiomegaly"]
    assert len(body["top_findings"]) == 6
    assert body["heatmap"].startswith("data:image/png;base64,")
    assert "radiologist" in body["disclaimer"]
    assert isinstance(body["elapsedMs"], int)


def test_the_response_says_whether_the_map_is_blank(client):
    assert post(client, image_file()).json()["heatmap_blank"] is False


def test_a_finding_can_be_requested(client):
    body = post(client, image_file(), data={"finding": "effusion"}).json()
    assert body["target"] == "Effusion"


def test_an_unknown_finding_is_a_422_not_a_crash(client):
    response = post(client, image_file(), data={"finding": "Unicorn"})
    assert response.status_code == 422
    assert "no finding called" in response.json()["detail"]


@pytest.mark.parametrize("payload", [b"not an image", b"%PDF-1.4 fake", image_file()[:50]])
def test_unreadable_files_are_a_422(client, payload):
    assert post(client, payload).status_code == 422


def test_an_empty_file_is_a_400(client):
    assert post(client, b"").status_code == 400


def test_a_tiny_image_is_a_422(client):
    assert post(client, image_file(size=(20, 20))).status_code == 422


def test_an_oversized_upload_is_a_413_and_is_not_read_in_full(client, monkeypatch):
    monkeypatch.setattr(service, "MAX_UPLOAD_BYTES", 1024)
    assert post(client, b"0" * 4096).status_code == 413


def test_the_file_extension_and_content_type_are_not_trusted(client):
    assert post(client, image_file(fmt="JPEG"), name="x.txt", type_="text/plain").status_code == 200


def test_no_key_set_means_open(client):
    assert post(client, image_file()).status_code == 200


def test_a_key_is_required_when_configured(client, monkeypatch):
    monkeypatch.setenv("XRAY_API_KEY", "secret")
    assert post(client, image_file()).status_code == 401
    assert post(client, image_file(), headers={"X-Xray-Key": "wrong"}).status_code == 401
    assert post(client, image_file(), headers={"X-Xray-Key": "secret"}).status_code == 200


def test_a_header_with_unusual_characters_is_refused_not_a_server_error(client, monkeypatch):
    monkeypatch.setenv("XRAY_API_KEY", "secret")
    response = post(client, image_file(), headers={"X-Xray-Key": "caf\xc3\xa9".encode("latin-1")})
    assert response.status_code == 401


def test_the_service_will_not_start_with_a_missing_or_weak_key(monkeypatch):
    service.app.state.model = FakeModel()
    service.app.state.allow_missing_key = False
    for value in (None, "", " " * 40, "short"):
        if value is None:
            monkeypatch.delenv("XRAY_API_KEY", raising=False)
        else:
            monkeypatch.setenv("XRAY_API_KEY", value)
        with pytest.raises(RuntimeError, match="XRAY_API_KEY"):
            with TestClient(service.app):
                pass
    monkeypatch.setenv("XRAY_API_KEY", "k" * 32)
    with TestClient(service.app) as ok:
        assert ok.get("/health").status_code == 200
    monkeypatch.delenv("XRAY_API_KEY", raising=False)
    monkeypatch.setenv("XRAY_ALLOW_NO_KEY", "1")
    with TestClient(service.app) as dev:
        assert dev.get("/health").status_code == 200
    service.app.state.model = None


def test_the_key_is_checked_before_the_upload_is_read(client, monkeypatch):
    monkeypatch.setenv("XRAY_API_KEY", "secret")
    seen = {"read": False}
    original = service.read_upload

    async def spy(file):
        seen["read"] = True
        return await original(file)

    monkeypatch.setattr(service, "read_upload", spy)
    assert post(client, image_file()).status_code == 401
    assert seen["read"] is False


def test_a_declared_oversize_is_refused_without_reading_the_body(client, monkeypatch):
    monkeypatch.setattr(service, "MAX_UPLOAD_BYTES", 1024)
    monkeypatch.setattr(service, "MULTIPART_OVERHEAD", 0)
    seen = {"read": False}
    original = service.read_upload

    async def spy(file):
        seen["read"] = True
        return await original(file)

    monkeypatch.setattr(service, "read_upload", spy)
    assert post(client, b"0" * 8192).status_code == 413
    assert seen["read"] is False


def test_a_request_without_a_declared_length_is_refused(client):
    response = client.post("/heatmap", content=iter([b"abc"]), headers={"Content-Type": "multipart/form-data; boundary=x"})
    assert response.status_code == 411


def test_the_interactive_docs_are_not_served(client):
    for path in ("/docs", "/redoc", "/openapi.json"):
        assert client.get(path).status_code == 404


def test_a_pile_up_is_refused_instead_of_queued_without_limit(client, monkeypatch):
    monkeypatch.setattr(service, "MAX_WAITING", 0)
    assert post(client, image_file()).status_code == 503


def test_an_overlong_finding_is_a_422(client):
    assert post(client, image_file(), data={"finding": "x" * 200}).status_code == 422
