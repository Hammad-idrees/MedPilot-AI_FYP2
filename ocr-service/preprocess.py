"""Optional image enhancement run before the vision model (OCR_PREPROCESS=true).

Steps: upscale small scans, estimate and correct page skew, then local contrast equalisation (CLAHE) to lift
faded print. Each step is conservative and falls back to the unmodified image on any failure, so enabling it
cannot make a scan unreadable by raising. Its effect is measured in benchmark/run.py, not assumed.
"""

import cv2
import numpy as np
from PIL import Image

MIN_SIDE = 1000  # upscale scans whose longest side is below this (low-resolution photos)
MAX_DESKEW_DEGREES = 10.0
MIN_DESKEW_DEGREES = 0.5


def _estimate_skew(gray):
    """Angle in degrees to rotate by, from the dominant text-line orientation. 0 when unsure."""
    binary = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)[1]
    coords = np.column_stack(np.where(binary > 0))
    if len(coords) < 500:
        return 0.0
    angle = cv2.minAreaRect(coords.astype(np.float32))[-1]
    angle = angle - 90 if angle > 45 else angle
    angle = -angle if abs(angle) <= 45 else 0.0
    return angle if MIN_DESKEW_DEGREES <= abs(angle) <= MAX_DESKEW_DEGREES else 0.0


def preprocess(image):
    """PIL image in, enhanced PIL image out (the input is returned unchanged on any error)."""
    try:
        array = cv2.cvtColor(np.array(image.convert("RGB")), cv2.COLOR_RGB2BGR)
        height, width = array.shape[:2]
        longest = max(height, width)
        if longest < MIN_SIDE:
            scale = MIN_SIDE / longest
            array = cv2.resize(array, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)
        gray = cv2.cvtColor(array, cv2.COLOR_BGR2GRAY)
        angle = _estimate_skew(gray)
        if angle:
            h, w = array.shape[:2]
            matrix = cv2.getRotationMatrix2D((w / 2, h / 2), angle, 1.0)
            array = cv2.warpAffine(array, matrix, (w, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
        lab = cv2.cvtColor(array, cv2.COLOR_BGR2LAB)
        lightness, a, b = cv2.split(lab)
        lightness = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8)).apply(lightness)
        array = cv2.cvtColor(cv2.merge((lightness, a, b)), cv2.COLOR_LAB2BGR)
        return Image.fromarray(cv2.cvtColor(array, cv2.COLOR_BGR2RGB))
    except Exception:
        return image
