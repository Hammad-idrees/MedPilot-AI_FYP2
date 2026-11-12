"""Turns positioned OCR words into lab-result rows and report metadata.

Pipeline: words -> (deskewed) visual lines -> per-line regex parsing -> catalog
normalization -> abnormal flagging."""

import math
import re
import statistics

from catalog import (
    PANEL_NAMES,
    REPORT_TYPE_PATTERNS,
    canonical_name,
    catalogue_unit,
    default_range,
    is_known_unit,
    match_test,
    normalize_unit,
    panel_of,
)

# ---------------------------------------------------------------- numbers / ranges

_NUM = r"\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?|\.\d+"
_DASH = r"(?:-|–|—|~|to)"
_BETWEEN_RE = re.compile(rf"(?<![\d.])({_NUM})\s*{_DASH}\s*({_NUM})(?![\d.])", re.I)
_UPPER_RE = re.compile(rf"(?:<=?|≤|less\s+than|up\s*to|below)\s*({_NUM})", re.I)
_LOWER_RE = re.compile(rf"(?:>=?|≥|more\s+than|greater\s+than|above)\s*({_NUM})", re.I)
_QUALIFIER = r"(?:<=|>=|≤|≥|<|>)"
_PURE_NUM_RE = re.compile(rf"^{_QUALIFIER}?(?:{_NUM})$")
# A whole value read as a number: optional comparison sign, optional minus, then digits with optional thousands commas.
_VALUE_RE = re.compile(rf"^\s*(?P<q>{_QUALIFIER})?\s*(?P<neg>-)?(?P<num>{_NUM})\s*$")
_QUALIFIER_SIGNS = {"<": "<", ">": ">", "<=": "<=", ">=": ">=", "≤": "<=", "≥": ">="}
# "N/A", "NA", "N.A." printed where a unit would be: not a unit.
_NOT_AVAILABLE_RE = re.compile(r"^n\.?/?a\.?$", re.I)
_GLUED_RE = re.compile(rf"^({_NUM})([A-Za-zµμ%/].*)$")

_QUALITATIVE = {
    "negative", "positive", "nil", "trace", "absent", "present", "reactive",
    "non-reactive", "nonreactive", "normal", "abnormal", "detected", "not",
}
_FLAG_TOKENS = {
    "h": "high", "hi": "high", "high": "high", "hh": "high", "↑": "high", "*h": "high",
    "l": "low", "lo": "low", "low": "low", "ll": "low", "↓": "low", "*l": "low",
}
_UNIT_HINT_RE = re.compile(
    r"(/|%|\^|10[³⁶⁹]|^fl$|^pg$|^sec(onds)?$|^ratio$|^iu$|^u$|^mm$|^hrs?$|^cumm$|^mmol|^mg|^g$|^ng|^pmol|^nmol|^meq)",
    re.I,
)

# Lines that carry patient/report details rather than results.
_META_RE = re.compile(
    r"\b(patient|name|age|sex|gender|dob|mr\s*no|mrn|reg(istration)?\s*no|lab\s*no|"
    r"sample|specimen|collected|received|reported|printed|report\s*date|"
    r"ref(erred)?\s*by|referring|consultant|physician|doctor|dr\.|phone|tel|cell|"
    r"address|page|visit|ward|bed|cnic|signature|pathologist|technologist|"
    r"verified|authori[sz]ed|end\s+of\s+report|method|remarks?|comments?|note)\b",
    re.I,
)
_HEADER_RE = re.compile(r"\b(test(\s*name)?|investigation|parameter|result|units?|reference|range|normal\s*values?|flag)\b", re.I)


def read_value(text):
    """'>100' -> (100.0, '>'); '13.2' -> (13.2, None); anything that is not a plain finite number -> (None, None).

    Only digits (with optional thousands commas and decimal point), one leading minus and one comparison sign are
    accepted, so 'nan', 'inf', '1e5' and '1_000' (which float() would take) are not numbers here."""
    if text is None:
        return None, None
    m = _VALUE_RE.match(str(text))
    if not m:
        return None, None
    try:
        number = float(m.group("num").replace(",", ""))
    except ValueError:
        return None, None
    if not math.isfinite(number):
        return None, None
    return (-number if m.group("neg") else number), _QUALIFIER_SIGNS.get(m.group("q"))


def to_number(text):
    return read_value(text)[0]


# Text that a lenient reader would take for a number although it is not a plain one: "nan", "inf", "1e5", "1_000", "1,5", "+3".
_NUMBER_LIKE_RE = re.compile(r"^[<>=≤≥\s]*[+-]?\s*(?:nan|inf(?:inity)?|[\d.,_]*\d[\d.,_]*(?:e[+-]?\d+)?)$", re.I)


def value_problem(text):
    """True when a reviewer-edited value looks like a number but is not a plain finite one. Blanks and words ("Negative") are fine."""
    if text is None or not str(text).strip():
        return False
    return read_value(text)[0] is None and bool(_NUMBER_LIKE_RE.match(str(text).strip()))


def parse_range(text):
    """'13 - 17', '<200', '>40', 'Up to 5' -> (low, high) or (None, None)."""
    if not text:
        return None, None
    m = _BETWEEN_RE.search(text)
    if m:
        lo, hi = to_number(m.group(1)), to_number(m.group(2))
        if lo is not None and hi is not None and lo <= hi:
            return lo, hi
    m = _UPPER_RE.search(text)
    if m:
        return None, to_number(m.group(1))
    m = _LOWER_RE.search(text)
    if m:
        return to_number(m.group(1)), None
    return None, None


def format_range(low, high):
    def f(v):
        return f"{v:g}"
    if low is not None and high is not None:
        return f"{f(low)}-{f(high)}"
    if high is not None:
        return f"<{f(high)}"
    if low is not None:
        return f">{f(low)}"
    return ""


def compute_status(value, low, high, lab_flag=None, qualifier=None):
    v = to_number(value)
    if v is not None and (low is not None or high is not None):
        # The true value lies in [lo_t, hi_t]: a single point, or open-ended when the report printed "<" or ">".
        lo_t = -math.inf if qualifier in ("<", "<=") else v
        hi_t = math.inf if qualifier in (">", ">=") else v
        if low is not None and (hi_t < low or (hi_t == low and qualifier == "<")):
            return "low"
        if high is not None and (lo_t > high or (lo_t == high and qualifier == ">")):
            return "high"
        if (low is None or lo_t >= low) and (high is None or hi_t <= high):
            return "normal"
        # "<5" against a ceiling of 4: the report does not say enough to call it either way.
        return lab_flag if lab_flag in ("high", "low") else "unknown"
    if lab_flag in ("high", "low"):
        return lab_flag
    return "unknown"


# ---------------------------------------------------------------- line building

def _box_geometry(box):
    xs = [p[0] for p in box]
    ys = [p[1] for p in box]
    (x0, y0), (x1, y1) = box[0], box[1]
    angle = math.degrees(math.atan2(y1 - y0, x1 - x0)) if x1 != x0 else 0.0
    return min(xs), max(xs), min(ys), max(ys), angle


def build_lines(words):
    """words: [{text, conf, box:[[x,y]*4]}] -> list of lines, each a list of words sorted left-to-right.

    Rotates word centres by the page's median skew so rows from tilted photos still group together."""
    items = []
    for w in words:
        if not w["text"].strip():
            continue
        x_min, x_max, y_min, y_max, angle = _box_geometry(w["box"])
        items.append({**w, "x": x_min, "x_max": x_max, "cy": (y_min + y_max) / 2, "h": max(1.0, y_max - y_min), "angle": angle, "width": x_max - x_min})
    if not items:
        return []

    long_boxes = [i["angle"] for i in items if i["width"] > 3 * i["h"]]
    skew = statistics.median(long_boxes) if long_boxes else 0.0
    if abs(skew) > 0.5:
        rad = math.radians(-skew)
        for i in items:
            cx = (i["x"] + i["x_max"]) / 2
            i["cy"] = cx * math.sin(rad) + i["cy"] * math.cos(rad)

    items.sort(key=lambda i: i["cy"])
    lines = []
    for item in items:
        best, best_dist = None, None
        for line in lines[-4:]:
            dist = abs(line["cy"] - item["cy"])
            # min() of the two heights: a tall watermark/logo box must not widen a row's tolerance,
            # otherwise it chains several table rows into one line.
            if dist <= 0.6 * min(line["h"], item["h"]) and (best_dist is None or dist < best_dist):
                best, best_dist = line, dist
        if best is None:
            lines.append({"cy": item["cy"], "h": item["h"], "heights": [item["h"]], "words": [item]})
        else:
            best["words"].append(item)
            best["heights"].append(item["h"])
            n = len(best["words"])
            best["cy"] = (best["cy"] * (n - 1) + item["cy"]) / n
            best["h"] = statistics.median(best["heights"])
    lines.sort(key=lambda l: l["cy"])
    return [sorted(l["words"], key=lambda w: w["x"]) for l in lines]


def line_text(line):
    return " ".join(w["text"].strip() for w in line)


# ---------------------------------------------------------------- row parsing

def _clean_name(name):
    name = re.sub(r"^\s*\d{1,3}[.)]?\s+", "", name)
    name = name.strip(" :.-*•|_=")
    return re.sub(r"\s+", " ", name)


def _tokenize(text):
    tokens = []
    for tok in text.split():
        m = _GLUED_RE.match(tok)
        if m and not _PURE_NUM_RE.match(tok):
            tokens.extend([m.group(1), m.group(2)])
        else:
            tokens.append(tok)
    return tokens


def _strip_qualifier(value):
    """'>100' -> '100' (the sign travels in the row's qualifier field); text that is not a number is left alone."""
    return value.lstrip("<>=≤≥ ") if _PURE_NUM_RE.match(value) else value


def _read_unit(parts):
    """Join unit-looking tokens into (printed, recognised): printed is what was read, recognised is it if it is a known unit, else ''."""
    def joined(tokens):
        unit = ""
        for part in tokens:
            glue = not unit or part.startswith("/") or unit.endswith(("/", "^"))
            unit += part if glue else f" {part}"
        return unit

    printed = joined(parts)
    # "g/dL P/6": a known unit followed by junk keeps the unit.
    for end in range(len(parts), 0, -1):
        candidate = joined(parts[:end])
        if is_known_unit(candidate):
            return printed, candidate
    return printed, ""


def parse_line(line):
    """Parse one visual line into a result row, or None if it isn't a result."""
    text = line_text(line)
    text = text.replace("–", "-").replace("—", "-").replace("|", " ")
    letters = sum(c.isalpha() for c in text)
    if letters < 2 or not re.search(r"\d|negative|positive|nil|trace|absent|present|reactive", text, re.I):
        return None

    # Reference range: prefer an explicit low-high pair, else the last bound expression.
    ref_text, ref_span = "", None
    between = list(_BETWEEN_RE.finditer(text))
    if between:
        m = between[-1]
        ref_text, ref_span = f"{m.group(1)}-{m.group(2)}", m.span()
    else:
        bounds = list(_UPPER_RE.finditer(text)) + list(_LOWER_RE.finditer(text))
        if bounds:
            m = max(bounds, key=lambda b: b.start())
            ref_text, ref_span = text[m.start():m.end()].strip(), m.span()
    working = text if ref_span is None else text[: ref_span[0]] + " " + text[ref_span[1]:]

    tokens = _tokenize(working)
    name_tokens, value, rest = [], None, []
    for idx, tok in enumerate(tokens):
        low = tok.lower().strip(":")
        is_num = bool(_PURE_NUM_RE.match(tok))
        name_letters = sum(c.isalpha() for c in " ".join(name_tokens))
        if name_letters >= 1 and (is_num or low in _QUALITATIVE):
            value = tok
            if low == "not" and idx + 1 < len(tokens):
                value = f"{tok} {tokens[idx + 1]}"
                rest = tokens[idx + 2:]
            else:
                rest = tokens[idx + 1:]
            break
        name_tokens.append(tok)
    if value is None:
        return None

    name = _clean_name(" ".join(name_tokens))
    if not name or len(name) > 60:
        return None
    code = match_test(name)
    if code is None and sum(c.isalpha() for c in name) < 2:
        return None

    lab_flag, unit_parts = None, []
    for tok in rest:
        low = tok.lower()
        if low in _FLAG_TOKENS and lab_flag is None:
            lab_flag = _FLAG_TOKENS[low]
        elif _NOT_AVAILABLE_RE.match(tok):
            continue
        elif _UNIT_HINT_RE.search(tok) and len(tok) <= 16 and not _PURE_NUM_RE.match(tok):
            unit_parts.append(tok)
        elif unit_parts:
            break
    printed_unit, recognised_unit = _read_unit(unit_parts)

    if code is None:
        if _META_RE.search(name) or _HEADER_RE.search(name):
            return None
        # Unknown test names need some structure to be trusted as a result row.
        if not (ref_text or recognised_unit or value.split()[0].lower() in _QUALITATIVE):
            return None

    unit, unit_source = recognised_unit, ("report" if recognised_unit else None)
    if printed_unit and not recognised_unit:
        # Never present text that is not a unit as the unit. The catalogue's unit stands in, and the row says so.
        unit = catalogue_unit(code) if code else ""
        unit_source = "catalogue" if unit else None

    number_value, qualifier = read_value(value)
    confidences = [w["conf"] for w in line]
    return {
        "rawName": name,
        "testCode": code,
        "testName": canonical_name(code) if code else name,
        "value": _strip_qualifier(value),
        "qualifier": qualifier,
        "unit": unit,
        "unitSource": unit_source,
        "printedUnit": printed_unit,
        "unitRecognised": bool(recognised_unit),
        "referenceRange": ref_text,
        "labFlag": lab_flag,
        "confidence": round(min(confidences) * 100, 1) if confidences else None,
    }


def _unit_fields(row, code):
    """unitRecognised / unitSource / printedUnit, kept truthful when a reviewer has edited the unit."""
    unit = (row.get("unit") or "").strip()
    printed = row.get("printedUnit") or ""
    if not unit:
        return {"unitRecognised": False, "unitSource": None, "printedUnit": printed}
    fallback = catalogue_unit(code) if code else ""
    if row.get("unitSource") == "catalogue" and fallback and normalize_unit(unit) == normalize_unit(fallback):
        return {"unitRecognised": False, "unitSource": "catalogue", "printedUnit": printed}
    return {"unitRecognised": is_known_unit(unit), "unitSource": "report", "printedUnit": printed or unit}


def evaluate_row(row, sex=None):
    """Fill numeric value, range bounds and status; apply a catalog default range if the report had none."""
    code = row.get("testCode") or match_test(row.get("testName") or "")
    low, high = parse_range(row.get("referenceRange"))
    range_source = "report" if (low is not None or high is not None) else None
    if range_source is None and code:
        d = default_range(code, row.get("unit"), sex)
        if d and (d["low"] is not None or d["high"] is not None):
            low, high = d["low"], d["high"]
            range_source = "default"
    reference = row.get("referenceRange") or ""
    if range_source == "default":
        reference = format_range(low, high)
    number, typed_qualifier = read_value(row.get("value"))
    qualifier = typed_qualifier or _QUALIFIER_SIGNS.get(row.get("qualifier") or "")
    return {
        **row,
        "testCode": code,
        "numericValue": number,
        "qualifier": qualifier,
        **_unit_fields(row, code),
        "referenceRange": reference,
        "refLow": low,
        "refHigh": high,
        "rangeSource": range_source,
        "status": compute_status(row.get("value"), low, high, row.get("labFlag"), qualifier),
    }


# ---------------------------------------------------------------- metadata

# Same separator twice (\2) so a range like "13.0-17.0" is never read as a date.
_DATE_RE = re.compile(
    r"\b((?:0?[1-9]|[12]\d|3[01])([/\-.])(?:0?[1-9]|1[0-2])\2(?:\d{4}|\d{2})(?![\d.\-])|\d{4}-\d{2}-\d{2}|"
    r"\d{1,2}[\s\-]?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s\-,]+\d{4})\b",
    re.I,
)
# [o0]: OCR often reads the letter O as zero ("Rep0rted").
_DATE_KEYS = [r"rep[o0]rt(ed)?\s*(date|[o0]n)?", r"c[o0]llect(ed|i[o0]n)\s*(date|[o0]n)?", r"sample\s*date", r"date"]
_PHYSICIAN_RE = re.compile(
    r"(?:ref(?:erred)?\.?\s*by|referring\s*(?:physician|doctor)|consultant|ref\.?\s*dr\.?)\s*[:\-]?\s*(.+)",
    re.I,
)
_LAB_RE = re.compile(r"\b(lab(oratory|oratories|s)?|diagnostics?|patholog(y|ies)|hospital|clinic|medical\s+cent(er|re))\b", re.I)


def _find_date(lines_text):
    for key in _DATE_KEYS:
        key_re = re.compile(key, re.I)
        for text in lines_text:
            km = key_re.search(text)
            if km:
                dm = _DATE_RE.search(text, km.end())
                if dm:
                    return dm.group(1)
    for text in lines_text:
        dm = _DATE_RE.search(text)
        if dm:
            return dm.group(1)
    return None


def _find_physician(lines_text):
    for text in lines_text:
        m = _PHYSICIAN_RE.search(text)
        if m:
            name = re.split(
                r"\s{2,}|\b(?:age|sex|gender|date|mr\s*no|patient|rep[o0]rt(?:ed)?|c[o0]llect(?:ed|i[o0]n)?|sample)\b",
                m.group(1),
                flags=re.I,
            )[0]
            name = name.strip(" :.-")
            if sum(c.isalpha() for c in name) >= 3:
                return name
    return None


def _find_lab_name(lines_text):
    for text in lines_text[:8]:
        if _LAB_RE.search(text) and not _META_RE.search(text) and len(text) <= 90:
            # drop phone numbers / long digit runs that sit on the same header line
            name = re.sub(r"[\d\s()+\-]{7,}$", "", text).strip(" :.-|")
            return name or None
    return None


def _find_report_type(lines_text, rows):
    joined = "\n".join(lines_text)
    for pattern, label in REPORT_TYPE_PATTERNS:
        if re.search(pattern, joined, re.I):
            return label
    panels = [panel_of(r["testCode"]) for r in rows if r.get("testCode")]
    panels = [p for p in panels if p in PANEL_NAMES]
    if panels:
        top = max(set(panels), key=panels.count)
        return PANEL_NAMES[top]
    return "Laboratory Report" if rows else None


def extract_metadata(lines_text, rows):
    return {
        "reportType": _find_report_type(lines_text, rows),
        "labName": _find_lab_name(lines_text),
        "labDate": _find_date(lines_text),
        "referringPhysician": _find_physician(lines_text),
    }


# ---------------------------------------------------------------- entry point

def parse_report(pages_words, sex=None):
    """pages_words: list (per page) of OCR words. Returns metadata, rows, confidence and raw text."""
    all_lines_text, rows, all_conf = [], [], []
    seen = set()
    for words in pages_words:
        all_conf.extend(w["conf"] for w in words)
        for line in build_lines(words):
            text = line_text(line)
            all_lines_text.append(text)
            row = parse_line(line)
            if not row:
                continue
            key = (row["testCode"] or row["testName"].lower(), row["value"])
            if key in seen:
                continue
            seen.add(key)
            rows.append(evaluate_row(row, sex))

    if rows:
        confidence = statistics.mean(r["confidence"] for r in rows if r["confidence"] is not None)
    elif all_conf:
        confidence = statistics.mean(all_conf) * 100
    else:
        confidence = 0.0

    return {
        "metadata": extract_metadata(all_lines_text, rows),
        "confidence": round(confidence, 1),
        "rows": rows,
        "rawText": "\n".join(all_lines_text),
    }
