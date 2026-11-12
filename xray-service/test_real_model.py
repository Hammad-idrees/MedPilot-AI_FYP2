"""Runs the real network. Skipped where PyTorch is not installed; in the Docker image the weights are already there."""
import io

import numpy as np
import pytest
from PIL import Image, ImageDraw, ImageFilter

pytest.importorskip("torch")
pytest.importorskip("torchxrayvision")

import heatmap as hm  # noqa: E402
from xray_model import XrayModel  # noqa: E402


@pytest.fixture(scope="module")
def model():
    return XrayModel()


def synthetic_chest(bright_blob=None):
    """A crude stand-in for a chest film: dark lung fields, a brighter mediastinum, optionally a bright blob in one lung."""
    image = Image.new("L", (512, 512), 70)
    draw = ImageDraw.Draw(image)
    draw.ellipse((60, 90, 230, 430), fill=30)
    draw.ellipse((282, 90, 452, 430), fill=30)
    draw.rectangle((235, 60, 277, 470), fill=150)
    if bright_blob:
        draw.ellipse(bright_blob, fill=235)
    return image.filter(ImageFilter.GaussianBlur(4))


def test_the_network_names_the_findings_in_the_report(model):
    for name in hm.REPORT_FINDINGS:
        assert name in model.pathologies


def test_scores_are_probabilities_and_stable_between_calls(model):
    x = hm.preprocess(synthetic_chest())
    first, _ = model.forward(x)
    second, _ = model.forward(x)
    assert first.shape == (len(model.pathologies),)
    assert np.all((first >= 0) & (first <= 1))
    assert np.allclose(first, second)


def test_the_map_is_a_7_by_7_grid_for_every_finding(model):
    x = hm.preprocess(synthetic_chest((90, 200, 170, 300)))
    for index in range(len(model.pathologies)):
        cam = model.cam_for(x, index)
        assert cam.shape == (7, 7)
        assert np.all(cam >= 0)


def test_the_map_depends_on_where_the_content_is(model):
    left = hm.normalise_cam(model.cam_for(hm.preprocess(synthetic_chest((80, 200, 170, 320))), model.pathologies.index("Effusion")))
    right = hm.normalise_cam(model.cam_for(hm.preprocess(synthetic_chest((300, 200, 390, 320))), model.pathologies.index("Effusion")))
    assert not np.allclose(left, right)


def test_end_to_end_screening_produces_an_overlay(model):
    buffer = io.BytesIO()
    synthetic_chest().convert("RGB").save(buffer, format="JPEG")
    result = hm.screen(hm.load_image(buffer.getvalue()), model.pathologies, model.forward, model.cam_for)
    assert result.target in result.scores
    assert Image.open(io.BytesIO(result.heatmap_png)).size == (512, 512)


def test_inference_fits_the_report_budget_of_fifteen_seconds(model):
    import time

    x = hm.preprocess(synthetic_chest())
    model.forward(x)  # warm-up
    started = time.perf_counter()
    probabilities, _ = model.forward(x)
    model.cam_for(x, int(np.argmax(probabilities)))
    assert time.perf_counter() - started < 15
