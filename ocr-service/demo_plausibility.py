"""Supervisor demo: plausibility check and trust score on typical OCR mistakes (no model needed).

    cd ocr-service && .venv/bin/python demo_plausibility.py
"""
from lab_parser import evaluate_row
from plausibility import score_row

CASES = [
    ("Correct read", "Hematocrit (HCT)", "49.5", "%", "40 - 50"),
    ("Dropped decimal (old PaddleOCR error)", "Hematocrit (HCT)", "495", "%", "40 - 50"),
    ("Extra digit", "Hemoglobin", "142", "g/dL", "13.0 - 17.0"),
    ("Unit missing", "Platelet Count", "250", "", "150 - 450"),
    ("Unreadable value left empty", "MCV", "", "fL", "80 - 100"),
]

print(f"{'case':40} {'value':>9} {'flag':>7} {'trust':>5}  issues / suggestion")
for label, name, value, unit, ref in CASES:
    row = evaluate_row({"testName": name, "testCode": None, "value": value, "unit": unit, "referenceRange": ref,
                        "confidence": None, "source": "vision"}, "M")
    scored = score_row(row)
    hint = ", ".join(scored["trustFactors"]) or "-"
    if scored["suggestedValue"] is not None:
        hint += f"  -> did you mean {scored['suggestedValue']:g}?"
    print(f"{label:40} {value or '(empty)':>9} {scored.get('status') or '-':>7} {scored['trustScore']:>5}  {hint}")
