"""Framework-free helpers for fine-tuning and evaluation (unit-tested without torch or a GPU)."""
import json
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from benchmark.metrics import score_report  # noqa: E402
from vision_reader import VisionResponse  # noqa: E402

IGNORE_INDEX = -100


# ---------------------------------------------------------------- training

def find_subsequence(sequence, pattern):
    """Index of the last occurrence of `pattern` in `sequence`, or -1."""
    n = len(pattern)
    for start in range(len(sequence) - n, -1, -1):
        if sequence[start:start + n] == pattern:
            return start
    return -1


def mask_labels(input_ids, assistant_header_ids, pad_id):
    """Supervise only the assistant answer.

    Everything up to and including the last "<|im_start|>assistant\\n" header (system prompt, image tokens,
    instruction) and all padding get IGNORE_INDEX, so the loss is the negative log-likelihood of the JSON answer
    alone. Without this the model would spend capacity learning to reproduce the prompt and the image
    placeholder tokens.
    """
    labels = list(input_ids)
    start = find_subsequence(input_ids, assistant_header_ids)
    cut = len(labels) if start < 0 else start + len(assistant_header_ids)
    for i in range(cut):
        labels[i] = IGNORE_INDEX
    for i, token in enumerate(input_ids):
        if token == pad_id:
            labels[i] = IGNORE_INDEX
    return labels


def load_jsonl(path):
    with open(path) as handle:
        return [json.loads(line) for line in handle if line.strip()]


# ---------------------------------------------------------------- evaluation

def parse_prediction(text):
    """Return (rows or None, schema_valid). Tolerates a ```json fence; never raises."""
    cleaned = (text or "").strip()
    if cleaned.startswith("```"):
        cleaned = cleaned.strip("`")
        cleaned = cleaned[cleaned.find("{"):] if "{" in cleaned else cleaned
    try:
        parsed = VisionResponse.model_validate_json(cleaned)
        return [row.model_dump() for row in parsed.rows], True
    except Exception:
        try:
            data = json.loads(cleaned)
            rows = data.get("rows") if isinstance(data, dict) else None
            return (rows if isinstance(rows, list) else None), False
        except Exception:
            return None, False


def abstention_counts(expected_rows, predicted_rows, unreadable):
    """For cells that were made unreadable: did the model abstain ("") or invent a value?

    Returns {"unreadable": n, "abstained": a, "hallucinated": h}. A hallucination is a non-empty value for a
    destroyed cell, the error that matters most clinically (a fabricated result looks trustworthy).
    """
    if not unreadable:
        return {"unreadable": 0, "abstained": 0, "hallucinated": 0}
    pairs, _extra = _pair(expected_rows, predicted_rows or [])
    abstained = hallucinated = 0
    for i in unreadable:
        got = pairs[i][1] if i < len(pairs) else None
        if got is None:
            continue
        if str(got.get("value") or "").strip():
            hallucinated += 1
        else:
            abstained += 1
    return {"unreadable": len(unreadable), "abstained": abstained, "hallucinated": hallucinated}


def _pair(expected_rows, predicted_rows):
    from benchmark.metrics import match_rows

    labels = [[r["testName"], r["value"], r["unit"], r["referenceRange"]] for r in expected_rows]
    return match_rows(labels, predicted_rows)


def score_example(example, prediction_text):
    """Field scores for one report, plus schema validity and abstention counts."""
    expected = json.loads(example["messages"][1]["content"][0]["text"])["rows"]
    rows, valid = parse_prediction(prediction_text)
    labels = [[r["testName"], r["value"], r["unit"], r["referenceRange"]] for r in expected]
    scored = score_report(labels, rows or [])
    scored.update(schema_valid=int(valid), parsed=int(rows is not None),
                  **abstention_counts(expected, rows, example["meta"].get("unreadable", [])))
    return scored


def paired_bootstrap(a, b, iterations=2000, seed=0):
    """95% CI and one-sided p-value for mean(b) - mean(a) over paired per-report scores.

    Reports are resampled with replacement, keeping each base/fine-tuned pair together, so the interval reflects
    report-to-report variance rather than treating rows as independent.
    """
    if len(a) != len(b) or not a:
        raise ValueError("need two equal-length, non-empty score lists")
    rng = random.Random(seed)
    n = len(a)
    observed = sum(b) / n - sum(a) / n
    deltas = []
    for _ in range(iterations):
        idx = [rng.randrange(n) for _ in range(n)]
        deltas.append(sum(b[i] for i in idx) / n - sum(a[i] for i in idx) / n)
    deltas.sort()
    low, high = deltas[int(0.025 * iterations)], deltas[int(0.975 * iterations) - 1]
    p_value = sum(1 for d in deltas if d <= 0) / iterations
    return {"delta": observed, "ci95": (low, high), "p_value": p_value}
