import math
import re

from catalog import match_test
from lab_parser import read_value


def _key(row):
    code = row.get("testCode") or match_test(row.get("testName") or "")
    if code:
        return f"code:{code}"
    name = re.sub(r"[^a-z0-9]+", "", str(row.get("testName") or "").lower())
    return f"name:{name}" if name else None


def _same_value(left, right):
    left_number, left_qualifier = read_value(left)
    right_number, right_qualifier = read_value(right)
    if left_number is not None and right_number is not None:
        return left_qualifier == right_qualifier and math.isclose(left_number, right_number, rel_tol=0.005, abs_tol=0.01)
    return str(left or "").strip().casefold() == str(right or "").strip().casefold()


def compare_readings(vision_rows, ocr_rows, *, checked):
    by_key = {}
    for row in ocr_rows:
        key = _key(row)
        if key:
            by_key.setdefault(key, []).append(row)

    rows = []
    for vision_row in vision_rows:
        row = {**vision_row, "source": "vision"}
        candidates = by_key.get(_key(row), []) if _key(row) else []
        if not checked:
            row["crossCheck"] = "unchecked"
        elif not candidates:
            row["crossCheck"] = "vision_only"
        else:
            ocr_row = candidates.pop(0)
            if _same_value(row.get("value"), ocr_row.get("value")):
                row["crossCheck"] = "agree"
            else:
                row["crossCheck"] = "disagree"
                row["ocrValue"] = str(ocr_row.get("value") or "")
        rows.append(row)

    if checked:
        for unmatched in (row for matches in by_key.values() for row in matches):
            rows.append({**unmatched, "source": "ocr", "crossCheck": "ocr_only"})
    return rows
