"""Regenerate the serving artifacts from the full-spec ensemble, but only if it beats the quick model on the validation fold.

Usage (from ai-engine/): python -m neural_risk.export_full
Compares the validation loss (survey-weighted BCE summed over the three heads) of the existing artifact with that of the new
ensemble (selected config from results/full/selected_config.json, seeds 0..M-1, mean of member probabilities). If the ensemble is
better the old artifacts are kept in artifacts_quick/ and artifacts/ is overwritten; otherwise nothing is written.
Conformal thresholds (alpha 0.10, LAC score) are recalibrated on the validation fold for the ensemble probabilities.
"""
from __future__ import annotations

import datetime
import json
import shutil
from pathlib import Path

import numpy as np
import torch

from .data import EXCLUDED, FEATURES, HEADS, MONOTONE, allowed_mask, load_splits, sign_matrix
from .ensemble import ensemble_mean, fit_stacked, pick_device, predict_members
from .model import MonotoneRiskNet
from .transport import conformal_quantile, true_class_scores

HERE = Path(__file__).resolve().parent
ARTIFACTS = HERE / "artifacts"
BACKUP = HERE / "artifacts_quick"
SELECTED = HERE / "results" / "full" / "selected_config.json"
ALPHA, MEMBERS = 0.10, 5


def val_loss(p: np.ndarray, val) -> float:
    y, w = val.y, val.w / val.w.mean()
    obs = ~np.isnan(y)
    p = np.clip(p, 1e-7, 1 - 1e-7)
    per = -(np.where(obs, y, 0) * np.log(p) + (1 - np.where(obs, y, 0)) * np.log(1 - p)) * obs
    return float((per * w[:, None]).sum() / w.sum())


def quick_val_probs(val) -> np.ndarray | None:
    weights = BACKUP / "risk_model.pt" if (BACKUP / "risk_model.pt").exists() else ARTIFACTS / "risk_model.pt"  # compare against the quick model
    if not weights.exists():
        return None
    blob = torch.load(weights, map_location="cpu")
    if blob.get("kind") == "stacked_ensemble":
        return None
    net = MonotoneRiskNet(allowed_mask(), sign_matrix(), init_scale=blob.get("init_scale", 0.05))
    net.load_state_dict(blob["state"])
    net.eval()
    with torch.no_grad():
        return torch.sigmoid(net(torch.as_tensor(val.x))).numpy().astype(np.float64)


def main() -> None:
    splits, info = load_splits()
    train, val = splits["train"], splits["val"]
    cfg = json.loads(SELECTED.read_text(encoding="utf-8"))["config"]
    device = pick_device()
    fit = fit_stacked(train.x, train.y, train.w, val.x, val.y, val.w, allowed=allowed_mask(), sign=sign_matrix(), member_seeds=list(range(MEMBERS)),
                      device=device, **{k: cfg[k] for k in ("hidden", "init_scale", "lr", "weight_decay")})
    pv = ensemble_mean(predict_members(fit.net, val.x))
    new_loss, old_probs = val_loss(pv, val), quick_val_probs(val)
    old_loss = None if old_probs is None else val_loss(old_probs, val)
    print(f"validation loss: existing artifact {old_loss}, new ensemble {new_loss:.5f}")
    if old_loss is not None and not new_loss < old_loss:
        print("new ensemble is NOT better on validation; artifacts left unchanged")
        return
    if (ARTIFACTS / "risk_model.pt").exists() and not BACKUP.exists():
        shutil.copytree(ARTIFACTS, BACKUP)
    thresholds, n_cal = {}, {}
    for k, head in enumerate(HEADS):
        keep = ~np.isnan(val.y[:, k])
        thresholds[head] = conformal_quantile(true_class_scores(val.y[keep, k], pv[keep, k]), ALPHA)
        n_cal[head] = int(keep.sum())
    net = fit.net.cpu()
    ARTIFACTS.mkdir(exist_ok=True)
    torch.save({"kind": "stacked_ensemble", "members": MEMBERS, "hidden": cfg["hidden"], "init_scale": cfg["init_scale"], "state": net.state_dict()},
               ARTIFACTS / "risk_model.pt")
    serving = {
        "features": list(FEATURES), "heads": list(HEADS), "scaler": info["scaler"], "alpha": ALPHA,
        "conformal_thresholds": thresholds, "n_calibration": n_cal, "monotone": MONOTONE, "excluded": EXCLUDED,
        "neural_fit": {**fit.config, "best_epoch_per_member": fit.epochs.tolist(), "val_loss_per_member": fit.best_val_loss.tolist(),
                       "val_loss_ensemble_total": new_loss, "val_loss_replaced_artifact": old_loss},
        "model_type": f"monotone multi-head additive network, ensemble of {MEMBERS} (mean probability)",
        "calibration_source": "validation fold (cluster-held-out, 2011-2014 cycles)",
        "trained_on": "NHANES 2011-2014 adults", "date": datetime.date.today().isoformat(),
    }
    (ARTIFACTS / "serving.json").write_text(json.dumps(serving, indent=2, default=float), encoding="utf-8")
    print("wrote", ARTIFACTS, thresholds, n_cal)


if __name__ == "__main__":
    main()
