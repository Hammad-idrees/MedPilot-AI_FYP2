"""Chest X-ray screening scores and a Grad-CAM heat map.

The model is a DenseNet-121 from the torchxrayvision project, trained on several public chest X-ray datasets. For each of
its 18 findings it gives a score between 0 and 1. The heat map shows which parts of the image pushed one finding's score up
(Grad-CAM). It is a research aid: it shows where the model looked, not where disease is.

Nothing in this module touches the network or the filesystem, apart from the weights the caller loads, so it can be tested
with a small stand-in network.
"""
from __future__ import annotations

import base64
import io
from dataclasses import dataclass
from typing import Callable, Sequence

import numpy as np
from PIL import Image, ImageOps

# The findings the project report names (Objective 5) come first when scores tie; the rest follow in model order.
REPORT_FINDINGS = ("Pneumonia", "Nodule", "Cardiomegaly", "Effusion")

MAX_PIXELS = 25_000_000  # chest films are 4 to 16 megapixels; anything bigger is refused before it is decoded
FORMATS = ["PNG", "JPEG", "TIFF", "WEBP", "BMP"]
MAX_CANDIDATES = 3  # findings tried when the best one has no map (each costs a forward and a backward pass)
MIN_SIDE = 64
INPUT_SIZE = 224
DISCLAIMER = (
    "Screening scores from a research model trained on public chest X-ray datasets, not validated on local patients. "
    "The heat map shows where the model looked, not where disease is. It does not replace a radiologist's reading."
)


class ImageRejected(ValueError):
    """The upload is not a usable chest X-ray image (unreadable, too small, or too large)."""


def load_image(data: bytes) -> Image.Image:
    """Decodes an upload into an 8-bit greyscale image, or raises ImageRejected."""
    Image.MAX_IMAGE_PIXELS = MAX_PIXELS
    try:
        with Image.open(io.BytesIO(data), formats=FORMATS) as probe:
            probe.verify()
        image = Image.open(io.BytesIO(data), formats=FORMATS)
        # the size is known from the header: refuse an oversized image before any pixel is decoded
        # (Pillow itself only warns up to twice MAX_IMAGE_PIXELS)
        if image.size[0] * image.size[1] > MAX_PIXELS:
            raise ImageRejected("The image is too large")
        if min(image.size) < MIN_SIDE:
            raise ImageRejected(f"The image is too small ({image.size[0]}x{image.size[1]}); the shortest side must be at least {MIN_SIDE} pixels")
        image.load()
    except ImageRejected:
        raise
    except Image.DecompressionBombError as error:
        raise ImageRejected("The image is too large") from error
    except (OSError, ValueError, Image.DecompressionBombError, SyntaxError) as error:
        raise ImageRejected("The file is not a readable image") from error
    image = ImageOps.exif_transpose(image)
    if image.mode in ("I;16", "I;16B", "I;16L"):
        array = np.asarray(image, dtype=np.float32)
        span = float(array.max() - array.min()) or 1.0
        return Image.fromarray(((array - array.min()) / span * 255).astype(np.uint8), mode="L")
    return image.convert("L")


def preprocess(image: Image.Image) -> np.ndarray:
    """Centre-crops to a square, resizes to 224 and scales to the -1024..1024 range the model expects. Shape (1, 224, 224)."""
    side = min(image.size)
    left, top = (image.size[0] - side) // 2, (image.size[1] - side) // 2
    square = image.crop((left, top, left + side, top + side)).resize((INPUT_SIZE, INPUT_SIZE), Image.BILINEAR)
    array = np.asarray(square, dtype=np.float32)
    return ((2 * (array / 255.0) - 1.0) * 1024.0)[None, :, :]


def normalise_cam(cam: np.ndarray) -> np.ndarray:
    """Scales a map to 0..1. A flat map (nothing stood out) stays at zero rather than being stretched into noise."""
    cam = np.maximum(cam, 0.0)
    peak = float(cam.max())
    return cam / peak if peak > 1e-8 else np.zeros_like(cam)


def colourise(cam: np.ndarray) -> np.ndarray:
    """Blue (low) to red (high) as an (h, w, 3) uint8 array, with no external colormap dependency."""
    value = np.clip(cam, 0.0, 1.0)
    red = np.clip(1.5 - np.abs(4 * value - 3), 0, 1)
    green = np.clip(1.5 - np.abs(4 * value - 2), 0, 1)
    blue = np.clip(1.5 - np.abs(4 * value - 1), 0, 1)
    return (np.stack([red, green, blue], axis=-1) * 255).astype(np.uint8)


def overlay_png(image: Image.Image, cam: np.ndarray, alpha: float = 0.45) -> bytes:
    """The (square, centre-cropped) X-ray with the map blended over it, as PNG bytes. Where the map is zero the image is untouched."""
    side = min(image.size)
    left, top = (image.size[0] - side) // 2, (image.size[1] - side) // 2
    base = image.crop((left, top, left + side, top + side)).resize((512, 512), Image.BILINEAR).convert("RGB")
    cam_image = Image.fromarray((cam * 255).astype(np.uint8), mode="L").resize((512, 512), Image.BILINEAR)
    weight = np.asarray(cam_image, dtype=np.float32)[..., None] / 255.0 * alpha
    heat = colourise(np.asarray(cam_image, dtype=np.float32) / 255.0).astype(np.float32)
    blended = np.asarray(base, dtype=np.float32) * (1 - weight) + heat * weight
    out = io.BytesIO()
    Image.fromarray(blended.astype(np.uint8)).save(out, format="PNG")
    return out.getvalue()


@dataclass
class Screening:
    scores: dict[str, float]
    target: str
    heatmap_png: bytes
    blank: bool = False  # True when the model found nothing in the image that raised any finding's score


def pick_rank(name: str) -> int:
    """Tie-break order: the report's findings first, then the rest in model order."""
    return REPORT_FINDINGS.index(name) if name in REPORT_FINDINGS else len(REPORT_FINDINGS)


def pick_target(scores: dict[str, float], requested: str | None = None) -> str:
    """The finding to explain: the requested one if the model has it, otherwise the highest score (ties go to the report's findings)."""
    if requested:
        for name in scores:
            if name.lower() == requested.lower():
                return name
        raise ImageRejected(f"The model has no finding called '{requested}'")
    return max(scores, key=lambda name: (round(scores[name], 6), -pick_rank(name)))


def screen(
    image: Image.Image,
    pathologies: Sequence[str],
    forward: Callable[[np.ndarray], tuple[np.ndarray, np.ndarray]],
    cam_for: Callable[[np.ndarray, int], np.ndarray],
    requested: str | None = None,
) -> Screening:
    """Scores the image and builds the heat map for one finding.

    `forward(x)` returns the model's scores for x of shape (1, 224, 224) as an array aligned with `pathologies`;
    `cam_for(x, index)` returns the raw (unnormalised) class activation map for that finding. Both are supplied by
    the caller, so the real network and a test stand-in go through the same code.
    """
    x = preprocess(image)
    probabilities, _ = forward(x)
    scores = {name: round(float(p), 4) for name, p in zip(pathologies, probabilities) if name}
    if not scores:
        raise ImageRejected("The model returned no scores")

    index_of = {name: index for index, name in enumerate(pathologies)}
    if requested:
        candidates = [pick_target(scores, requested)]
    else:
        # The highest-scoring finding first. If nothing in the image raised its score the map is blank, which tells the
        # doctor nothing, so the next finding that does have a map is explained instead.
        candidates = sorted(scores, key=lambda name: (-round(scores[name], 6), pick_rank(name)))[:MAX_CANDIDATES]
    first_map = None
    for name in candidates:
        cam = normalise_cam(np.asarray(cam_for(x, index_of[name]), dtype=np.float32))
        if first_map is None:
            first_map = (name, cam)
        if cam.any():
            return Screening(scores=scores, target=name, heatmap_png=overlay_png(image, cam))
    name, cam = first_map
    return Screening(scores=scores, target=name, heatmap_png=overlay_png(image, cam), blank=True)


def to_data_url(png: bytes) -> str:
    return "data:image/png;base64," + base64.b64encode(png).decode("ascii")
