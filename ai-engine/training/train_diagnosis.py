"""Train and evaluate the diagnosis model from the CSVs in data/raw; writes models/diagnosis.joblib and diagnosis_card.json.

Run from the ai-engine folder:  python training/train_diagnosis.py          (full evaluation, a few minutes)
                                python training/train_diagnosis.py --quick  (small settings, for a smoke test)
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from diagnosis_engine.training import MODEL_DIR, train_diagnosis  # noqa: E402


def main() -> None:
    card = train_diagnosis(MODEL_DIR, quick="--quick" in sys.argv)
    ev = card["evaluation"]
    sel = card["selected_model"]
    print(f"\nSelected: {sel['description']}")
    print(f"Nested CV (Symptom2Disease, as written): top-1 {ev['nested_cv']['top1_accuracy']:.3f}  top-3 {ev['nested_cv']['top3_accuracy']:.3f}  "
          f"macro-F1 {ev['nested_cv']['macro_f1']:.3f}  log loss {ev['nested_cv']['log_loss']:.3f}  ECE {ev['nested_cv']['ece']:.3f}")
    for k, r in ev["robustness_by_symptom_count"].items():
        o = ev["robustness_with_overlap"][k]
        print(f"  {k} symptoms: top-1 {r['top1_accuracy']:.3f}  top-3 {r['top3_accuracy']:.3f}   "
              f"+1 overlapping: top-1 {o['top1_accuracy']:.3f}  top-3 {o['top3_accuracy']:.3f}  ECE {o['ece']:.3f}  mean top p {o['mean_top_probability']:.3f}")
    print(f"Abstention threshold: {ev['abstention']['chosen']}")


if __name__ == "__main__":
    main()
