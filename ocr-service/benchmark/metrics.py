"""Scoring helpers for the OCR benchmark (pure functions, unit-tested)."""
import re


def _norm(text):
    return re.sub(r"[^a-z0-9]+", "", str(text or "").lower())


def _num(text):
    try:
        return float(str(text).strip())
    except ValueError:
        return None


def same_value(expected, got):
    a, b = _num(expected), _num(got)
    if a is not None and b is not None:
        return a == b
    return _norm(expected) == _norm(got)


def same_range(expected, got):
    return _norm(expected) == _norm(got)


def same_unit(expected, got):
    return _norm(expected) == _norm(got)


def edit_distance(a, b):
    previous = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        current = [i]
        for j, cb in enumerate(b, 1):
            current.append(min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (ca != cb)))
        previous = current
    return previous[-1]


def match_rows(expected, rows):
    """Pair each labelled row with the best extracted row by test name (each extracted row used once)."""
    remaining = list(rows)
    pairs = []
    for label in expected:
        want = _norm(label[0])
        best = None
        for row in remaining:
            got = _norm(row.get("testName"))
            if got == want or want in got or got in want and got:
                best = row
                break
        if best is not None:
            remaining.remove(best)
        pairs.append((label, best))
    return pairs, len(remaining)


def score_report(expected, rows):
    pairs, extra = match_rows(expected, rows)
    total = len(expected)
    found = sum(1 for _l, r in pairs if r)
    name = found
    value = sum(1 for l, r in pairs if r and same_value(l[1], r.get("value")))
    unit = sum(1 for l, r in pairs if r and same_unit(l[2], r.get("unit")))
    rng = sum(1 for l, r in pairs if r and same_range(l[3], r.get("referenceRange")))
    # character error rate over the value field (missing row counts as a fully wrong value)
    chars = sum(max(len(str(l[1])), 1) for l, _r in pairs)
    errors = sum(edit_distance(str(l[1]), str((r or {}).get("value") or "")) for l, r in pairs)
    return {
        "expected": total, "found": found, "extra": extra,
        "name": name, "value": value, "unit": unit, "range": rng,
        "valueCharErrors": errors, "valueChars": chars,
    }


def add_scores(items):
    keys = ("expected", "found", "extra", "name", "value", "unit", "range", "valueCharErrors", "valueChars")
    return {k: sum(i[k] for i in items) for k in keys}


def percent(part, whole):
    return round(100 * part / whole, 1) if whole else None
