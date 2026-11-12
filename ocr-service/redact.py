"""What may be shown to the AI reader: the results table only, with every patient detail removed.

The AI second reader (and the AI text clean-up) in the MedPilot backend never receives a patient's name, CNIC,
phone number, address, referring doctor or record number. Here we find the results table (the band between the
first and the last line that reads as a test result) and:
  - black out everything above and below that band (the report header with the patient block, the signature),
  - inside the band, black out any line that carries patient or report details, and any word that looks like a
    CNIC, a phone number or a long record number.
When no result line can be found the table cannot be located safely, and nothing is released.
"""
import base64
import re

import cv2

from lab_parser import _META_RE, build_lines, line_text, parse_line

# CNIC (12345-1234567-1), Pakistani mobile numbers (0300 1234567, +92 300 1234567) and long runs of digits (record numbers)
_ID_RE = re.compile(r"\d{5}-?\d{7}-?\d|(?:\+92|0)\s?3\d{2}[-\s]?\d{7}|\d{7,}")
REDACTED = "[redacted]"
# Claude's recommended largest image side: larger images are scaled down anyway
MAX_SIDE = 1568
PAD = 4


def _box(words):
    xs = [p[0] for w in words for p in w["box"]]
    ys = [p[1] for w in words for p in w["box"]]
    return min(xs), min(ys), max(xs), max(ys)


def _band(lines):
    """Index of the first and last line that parse as a result row, or None."""
    hits = [i for i, line in enumerate(lines) if parse_line(line) and not _META_RE.search(line_text(line))]
    return (hits[0], hits[-1]) if hits else None


def _is_identifying(text):
    return bool(_META_RE.search(text))


def redact_page_text(words):
    """The text lines of the results table, identifiers removed. Empty when the table cannot be found."""
    lines = build_lines(words)
    band = _band(lines)
    if band is None:
        return []
    kept = []
    for line in lines[band[0] : band[1] + 1]:
        text = line_text(line)
        if _is_identifying(text):
            continue
        kept.append(_ID_RE.sub(REDACTED, text))
    return kept


def redact_page_image(img, words):
    """A copy of the page image showing only the results table, or None when the table cannot be found.

    `words` must be in the image's pixel coordinates."""
    lines = build_lines(words)
    band = _band(lines)
    if band is None:
        return None
    out = img.copy()
    height, width = out.shape[:2]
    _, top, _, _ = _box(lines[band[0]])
    _, _, _, bottom = _box(lines[band[1]])
    out[: max(0, int(top) - PAD), :] = 0
    out[min(height, int(bottom) + PAD) :, :] = 0
    for line in lines[band[0] : band[1] + 1]:
        if _is_identifying(line_text(line)):
            x0, y0, x1, y1 = _box(line)
            out[max(0, int(y0) - PAD) : int(y1) + PAD, :] = 0
            continue
        for word in line:
            if _ID_RE.search(word["text"]):
                x0, y0, x1, y1 = _box([word])
                out[max(0, int(y0) - PAD) : int(y1) + PAD, max(0, int(x0) - PAD) : int(x1) + PAD] = 0
    return out


def encode_jpeg(img):
    """Base64 JPEG no larger than MAX_SIDE on its longest side."""
    height, width = img.shape[:2]
    longest = max(height, width)
    if longest > MAX_SIDE:
        scale = MAX_SIDE / longest
        img = cv2.resize(img, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    ok, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 85])
    if not ok:
        return None
    return base64.b64encode(buf.tobytes()).decode("ascii")
