"""Fits Diagnosis 2.0 Phase 3 (age/sex/season priors and conformal answer sets) on the trained core model.

Run from the ai-engine folder, after training/train_diagnosis_v2.py:
    python training/fit_diagnosis_v2_phase3.py
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from diagnosis_v2.models.train_phase3 import MODEL_DIR, fit  # noqa: E402


def main() -> None:
    r = fit()
    e = r["context"]["test_effect_ddxplus"]
    print(f"\ncontext priors (strength {r['context']['strength']}) on {e['n']} DDXPlus test cases:")
    print(f"  without: {e['without']}\n  with:    {e['with']}\n  McNemar: {e['mcnemar_with_vs_without']}")
    c = r["conformal"]
    print(f"\nconformal sets ({c['target_coverage']:.0%} target, calibrated on {c['calibrated_on']}), chosen: {c['chosen']}")
    for method, m in c["methods"].items():
        print(f"  {method}: quantile per bucket {m['q_by_bucket']}")
        for name, label in (("test_real", "real test, per-bucket q"), ("test_real_single_quantile", "real test, one q")):
            for b, g in m[name].items():
                print(f"    {label:<24} {b:<4} n={g['n']:<4} coverage {g['coverage']:.3f}  mean size {g['mean_size']:.2f}  "
                      f"single {g['single_disease_share']:.1%} (right {g['single_disease_accuracy']})")
    print(f"\nsaved to {MODEL_DIR} in {r['seconds']} s")


if __name__ == "__main__":
    main()
