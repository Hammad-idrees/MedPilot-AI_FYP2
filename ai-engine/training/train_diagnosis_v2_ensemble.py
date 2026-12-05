"""Diagnosis 2.0 Phase 5: knowledge model + logistic regression + XGBoost ensemble, then re-fits Phase 3 and 4 on it.

Run from the ai-engine folder, after training/train_diagnosis_v2.py:
    python training/train_diagnosis_v2_ensemble.py
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from diagnosis_v2.models.train_ensemble import MODEL_DIR, fit  # noqa: E402


def main() -> None:
    r = fit()
    print(f"\nweights {r['weights']}")
    print(f"{'model':<10}{'group':<9}{'n':>7}{'top1':>8}{'top3':>8}{'balanced':>10}{'logloss':>9}{'ECE':>7}")
    for name, groups in r["test"].items():
        for g, m in groups.items():
            print(f"{name:<10}{g:<9}{m['n']:>7}{m['top1_accuracy']:>8.3f}{m['top3_accuracy']:>8.3f}"
                  f"{m['balanced_accuracy']:>10.3f}{m['log_loss']:>9.3f}{m['ece']:>7.3f}")
    print("\nensemble vs XGBoost alone (McNemar):")
    for g, t in r["mcnemar_ensemble_vs_xgboost"].items():
        print(f"  {g:<8} {t}")
    print("\nagreement:")
    for g, a in r["agreement"].items():
        print(f"  {g:<8} {a}")
    print(f"\nsaved to {MODEL_DIR} in {r['seconds']} s")


if __name__ == "__main__":
    main()
