"""Diagnosis 2.0 research mode: fits the XGBoost + logistic + TabPFN ensemble's answer sets (CPU, a few seconds).

Run from the ai-engine folder, after `python -m modal run cloud/tabpfn_modal.py` (offline comparison) and
`python -m modal run cloud/tabpfn_modal.py::calibrate`:
    python training/fit_diagnosis_v2_tabpfn.py
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from diagnosis_v2.models.train_tabpfn_ensemble import fit  # noqa: E402

if __name__ == "__main__":
    fit()
