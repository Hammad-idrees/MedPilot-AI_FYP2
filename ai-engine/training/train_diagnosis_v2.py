"""Trains the Diagnosis 2.0 core model (XGBoost, 30 diseases) on data/processed/diagnosis_v2/.

Run from the ai-engine folder, after training/build_diagnosis_v2_data.py:
    python training/train_diagnosis_v2.py
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from diagnosis_v2.models.train_core import MODEL_DIR, train  # noqa: E402


def main() -> None:
    report = train()
    print("\ntest results")
    for group, r in report["test"].items():
        print(f"  {group:<22} n={r['n']:>6}  top1 {r['top1_accuracy']:.3f}  top3 {r['top3_accuracy']:.3f}  "
              f"balanced {r['balanced_accuracy']:.3f}  ECE {r['ece']:.3f}")
    a = report["abstention"]
    print(f"  abstain below {a['threshold']} (chosen on real validation cases): answers {a['test_real_coverage']:.1%} "
          f"of real test cases, {a['test_real_accuracy_answered']:.1%} of them right")
    v = report["versus_v1"]
    if v:
        print(f"\nversus v1 on {v['n']} test cases of v1's 19 diseases: v1 {v['v1_top1']:.3f}, "
              f"v2 (of 30) {v['v2_top1_of_30']:.3f}, v2 (of 19) {v['v2_top1_of_19']:.3f}; "
              f"McNemar p = {v['mcnemar_v2_of_30_vs_v1']['p_value']}")
        for source, row in v["by_source"].items():
            print(f"  {source:<8} {row}")
    print(f"\nsaved to {MODEL_DIR} in {report['seconds']} s")


if __name__ == "__main__":
    main()
