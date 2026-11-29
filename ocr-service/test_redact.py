"""Optional report redaction helper tests; the local OCR service does not invoke this module."""
import numpy as np

from redact import redact_page_image, redact_page_text


def word(text, x, y, w=None, h=20):
    w = w or 12 * len(text)
    return {"text": text, "conf": 0.99, "box": [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]}


def line(y, *parts):
    out, x = [], 20
    for part in parts:
        out.append(word(part, x, y))
        x += 12 * len(part) + 30
    return out


PAGE = (
    line(20, "City", "Diagnostic", "Laboratory")
    + line(60, "Patient", "Name:", "Ali", "Khan")
    + line(100, "CNIC:", "35202-1234567-1", "Phone:", "0300-1234567")
    + line(140, "Test", "Result", "Unit", "Reference")
    + line(180, "Hemoglobin", "13.2", "g/dL", "13.0-17.0")
    + line(220, "Remarks:", "patient", "fasting")
    + line(260, "WBC", "7.5", "10^3/uL", "4.0-11.0")
    + line(300, "Platelets", "250", "10^3/uL", "150-450")
    + line(340, "Pathologist", "Dr", "Sara")
)


def test_text_keeps_only_result_lines_without_identifiers():
    text = "\n".join(redact_page_text(PAGE))
    assert "Hemoglobin 13.2" in text and "WBC 7.5" in text and "Platelets 250" in text
    for secret in ["Ali", "Khan", "35202", "0300", "Sara", "Diagnostic", "fasting"]:
        assert secret not in text


def test_a_cnic_or_phone_inside_the_table_is_removed():
    page = PAGE + line(280, "Note", "for", "0300-7654321")
    assert "7654321" not in "\n".join(redact_page_text(page))


def test_nothing_is_released_when_no_results_table_is_found():
    header_only = line(20, "Patient", "Name:", "Ali", "Khan") + line(60, "Address", "Lahore")
    assert redact_page_text(header_only) == []
    assert redact_page_image(np.full((200, 600, 3), 255, np.uint8), header_only) is None


def test_image_is_blacked_out_outside_the_table_and_on_identifying_lines():
    img = np.full((400, 800, 3), 255, np.uint8)
    out = redact_page_image(img, PAGE)
    assert out is not None
    # the header with the patient's name and CNIC, and the signature below the table, are black
    assert out[70, 50].sum() == 0 and out[110, 50].sum() == 0 and out[350, 50].sum() == 0
    # the result rows are untouched
    assert out[190, 50].sum() == 255 * 3 and out[270, 50].sum() == 255 * 3
    # the "Remarks" line inside the table is blacked out too
    assert out[230, 50].sum() == 0
    # the original is not modified
    assert img[70, 50].sum() == 255 * 3
