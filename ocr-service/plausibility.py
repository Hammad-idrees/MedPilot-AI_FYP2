"""Clinical plausibility and row trust scoring for OCR rows.

The vision model reports no confidence, so reliability is derived from independent evidence about each row:
is the number physiologically plausible against the range, is the unit known, did a second reader agree.
These are heuristics to guide the receptionist's review, not a calibrated probability, and they never change
the value or the clinical flag. A "possible_decimal_slip" only suggests a corrected value.
"""

# A value this many times beyond the range edge is treated as suspicious.
SUSPICIOUS_FACTOR = 5
SLIP_FACTORS = (10, 100, 0.1, 0.01)


def _inside(value, low, high):
    return (low is None or value >= low) and (high is None or value <= high)


def check_plausibility(row):
    """Return {"issues": [...], "suggestedValue": float|None} for one evaluated row."""
    number = row.get("numericValue")
    low, high = row.get("refLow"), row.get("refHigh")
    issues = []
    suggestion = None
    if number is None:
        return {"issues": issues, "suggestedValue": None}
    if number < 0:
        issues.append("negative_value")
    far_above = high is not None and high > 0 and number > high * SUSPICIOUS_FACTOR
    far_below = low is not None and low > 0 and 0 <= number < low / SUSPICIOUS_FACTOR
    if far_above:
        issues.append("far_above_range")
    if far_below:
        issues.append("far_below_range")
    if (far_above or far_below) and (low is not None or high is not None):
        for factor in SLIP_FACTORS:
            candidate = round(number / factor if factor >= 1 else number * (1 / factor), 4)
            if _inside(candidate, low, high):
                issues.append("possible_decimal_slip")
                suggestion = candidate
                break
    return {"issues": issues, "suggestedValue": suggestion}


# (factor name, points removed). Heuristic weights, documented for the report.
_PENALTIES = {
    "negative_value": ("implausible_value", 40),
    "far_above_range": ("implausible_value", 25),
    "far_below_range": ("implausible_value", 25),
    "possible_decimal_slip": ("decimal_slip", 20),
}


def score_row(row):
    """Add trustScore (0-100), trustFactors (reasons) and plausibility fields to a row copy."""
    plausibility = check_plausibility(row)
    penalties = {}
    for issue in plausibility["issues"]:
        name, points = _PENALTIES[issue]
        penalties[name] = max(penalties.get(name, 0), points)

    value_text = str(row.get("value") or "").strip()
    qualitative = bool(value_text) and any(c.isalpha() for c in value_text) and row.get("numericValue") is None
    if not value_text:
        penalties["no_value"] = 50
    elif row.get("numericValue") is None and not qualitative:
        penalties["unparsed_value"] = 30
    if not row.get("testCode"):
        penalties["unknown_test"] = 15
    if not qualitative:
        if not (row.get("unit") or "").strip():
            penalties["no_unit"] = 10
        elif not row.get("unitRecognised"):
            penalties["unknown_unit"] = 15
        if row.get("rangeSource") is None:
            penalties["no_range"] = 10
        elif row.get("rangeSource") == "default":
            penalties["default_range"] = 5
    cross = row.get("crossCheck")
    if cross == "disagree":
        penalties["readers_disagree"] = 35
    elif cross == "ocr_only":
        penalties["single_fallback_reader"] = 10

    score = max(0, 100 - sum(penalties.values()))
    return {
        **row,
        "plausibilityIssues": plausibility["issues"],
        "suggestedValue": plausibility["suggestedValue"],
        "trustScore": score,
        "trustFactors": sorted(penalties, key=lambda k: -penalties[k]),
    }
