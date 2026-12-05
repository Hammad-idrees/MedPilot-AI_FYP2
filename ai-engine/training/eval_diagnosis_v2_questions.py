"""Diagnosis 2.0 Phase 4: fits the symptom table and simulates questioning (accuracy vs number of questions).

Run from the ai-engine folder, after training/fit_diagnosis_v2_phase3.py:
    python training/eval_diagnosis_v2_questions.py
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from diagnosis_v2.models.eval_phase4 import MODEL_DIR, run  # noqa: E402


def main() -> None:
    r = run()
    for group, policies in r["test"].items():
        print(f"\n{group} test cases (n={policies['info_gain']['n']}), starting from {r['start_symptoms']} symptoms")
        print(f"  {'policy':<10}" + "".join(f"  q={k:<14}" for k in range(r['max_questions'] + 1)))
        for policy, res in policies.items():
            print(f"  {policy:<10}" + "".join(f"  {s['top1']:.3f}/{s['mean_set_size']:<4.2f}/{s['set_coverage']:.2f}"
                                              for s in res["steps"]))
    print("\n(each cell: top-1 accuracy / mean answer-set size / set coverage)")
    print(f"saved to {MODEL_DIR} in {r['seconds']} s")


if __name__ == "__main__":
    main()
