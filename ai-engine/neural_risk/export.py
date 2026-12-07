"""Produce the serving artifact for POST /predict/neural-risk (the training run in run.py does not save the network).

Usage (from ai-engine/): python -m neural_risk.export
Trains the validation-selected configuration (init_scale 0.3, lr 1e-2, seed 0, CPU), calibrates a binary split-conformal
threshold per head on the validation fold, and writes artifacts/risk_model.pt and artifacts/serving.json.
"""
from __future__ import annotations

import datetime
import json
from pathlib import Path

import numpy as np
import torch

from .data import EXCLUDED, FEATURES, HEADS, MONOTONE, load_splits
from .train import predict_neural, train_neural
from .transport import conformal_quantile, true_class_scores

ARTIFACTS = Path(__file__).resolve().parent / "artifacts"
ALPHA = 0.10
INIT_SCALE, LR, SEED = 0.3, 1e-2, 0


def main() -> None:
    ARTIFACTS.mkdir(exist_ok=True)
    splits, info = load_splits()
    train, val = splits["train"], splits["val"]
    net, fit = train_neural(train, val, seed=SEED, device="cpu", init_scale=INIT_SCALE, lr=LR)
    pv = predict_neural(net, val.x)
    thresholds, n_cal = {}, {}
    for k, head in enumerate(HEADS):
        keep = ~np.isnan(val.y[:, k])
        thresholds[head] = conformal_quantile(true_class_scores(val.y[keep, k], pv[keep, k]), ALPHA)
        n_cal[head] = int(keep.sum())
    torch.save({"state": net.state_dict(), "init_scale": INIT_SCALE}, ARTIFACTS / "risk_model.pt")
    serving = {
        "features": list(FEATURES), "heads": list(HEADS), "scaler": info["scaler"], "alpha": ALPHA,
        "conformal_thresholds": thresholds, "n_calibration": n_cal, "monotone": MONOTONE, "excluded": EXCLUDED,
        "neural_fit": fit, "calibration_source": "validation fold (cluster-held-out, 2011-2014 cycles)",
        "trained_on": "NHANES 2011-2014 adults", "date": datetime.date.today().isoformat(),
    }
    (ARTIFACTS / "serving.json").write_text(json.dumps(serving, indent=2, default=float), encoding="utf-8")
    print("wrote", ARTIFACTS, thresholds, n_cal)


if __name__ == "__main__":
    main()
