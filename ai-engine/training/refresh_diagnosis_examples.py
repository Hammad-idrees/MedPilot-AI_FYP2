"""Recompute the worked lab examples in the model card after the evidence rules change (no retraining).

Run from the ai-engine folder:  python training/refresh_diagnosis_examples.py && python training/diagnosis_report.py
"""
import json
import sys
from pathlib import Path

import joblib

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from diagnosis_engine.evidence import load_rules  # noqa: E402
from diagnosis_engine.predict import DiagnosisEngine  # noqa: E402
from diagnosis_engine.training import EXAMPLES, MODEL_DIR  # noqa: E402


def main() -> None:
    path = MODEL_DIR / "diagnosis.joblib"
    artifact = joblib.load(path)
    engine = DiagnosisEngine(MODEL_DIR)
    examples = []
    for ex in EXAMPLES:
        out = engine.predict(ex["symptoms"], ex["vitals"], ex["labs"])
        examples.append({"title": ex["title"], "symptoms": ex["symptoms"], "vitals": ex["vitals"],
                         "labs": [{k: v for k, v in lab.items() if k != "daysAgo"} for lab in ex["labs"]],
                         "top": [{"disease": t["disease"], "probability": t["probability"], "symptomProbability": t["symptomProbability"]}
                                 for t in out["top"]],
                         "status": out["status"]})
    rules = load_rules()
    artifact["card"]["evidence"].update({"examples": examples, "status": rules["status"]})
    joblib.dump(artifact, path)
    (MODEL_DIR / "diagnosis_card.json").write_text(json.dumps(artifact["card"], indent=2), encoding="utf-8")
    for ex in examples:
        print(ex["title"], [(t["disease"], t["probability"]) for t in ex["top"]])


if __name__ == "__main__":
    main()
