"""Learn the dengue lab likelihood ratios from real patients and evaluate a dengue-vs-other-fever model.

Writes diagnosis_engine/evidence_learned.json (used by the application: it replaces the estimated dengue factors for
platelets and WBC) and models/dengue_real_card.json (the evaluation, for the report).

Run from the ai-engine folder:  python training/learn_dengue_evidence.py
"""
import json
import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from diagnosis_engine.real_dengue import run  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent


def main() -> None:
    result = run()
    learned = {
        "learned_on": date.today().isoformat(),
        "source": f"{result['dataset']['patients']} febrile patients tested for dengue, Dhaka, Bangladesh "
                  f"({result['dataset']['dengue']} dengue, {result['dataset']['other_fever']} other fever); {result['dataset']['source']}",
        "disease": "dengue",
        "labs": {code: [{"from": b["from"], "below": b["below"], "factor": b["ratio"], "ci95": b["ci95"]} for b in bins]
                 for code, bins in result["likelihood_ratios"].items()},
    }
    (ROOT / "diagnosis_engine" / "evidence_learned.json").write_text(json.dumps(learned, indent=2), encoding="utf-8")
    (ROOT / "models").mkdir(exist_ok=True)
    (ROOT / "models" / "dengue_real_card.json").write_text(json.dumps(result, indent=2), encoding="utf-8")

    print(f"Dataset: {result['dataset']['patients']} patients ({result['dataset']['dengue']} dengue)")
    for code, bins in result["likelihood_ratios"].items():
        for b in bins:
            print(f"  {code} {b['bin']:>12}: dengue x{b['ratio']}  (95% CI {b['ci95'][0]}-{b['ci95'][1]}; {b['dengue']} dengue / {b['other']} other)")
    for group, models in result["models"].items():
        if group.endswith("coefficients"):
            continue
        print(f"  {group}: " + ", ".join(f"{m} AUC {v['auc']:.3f} (sens {v['sensitivity']:.2f}, spec {v['specificity']:.2f})" for m, v in models.items()))
    print("  coefficients:", result["models"]["logistic_regression_coefficients"])


if __name__ == "__main__":
    main()
