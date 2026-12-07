"""End-to-end run: train, evaluate, audit, write results/risk_results.json. Usage: python -m neural_risk.run"""
from __future__ import annotations

import datetime
import os
import json
import sys
import time
from pathlib import Path

import numpy as np
import torch

from .data import EXCLUDED, HEADS, KIDNEY_LABEL_DEFINITION, LABEL_NOTES, MONOTONE, load_splits
from .evaluate import bootstrap_multipliers, evaluate_head
from .train import predict_neural, train_baselines, train_neural
from .transport import RATIO_HIGH, RATIO_LOW, audit_shift

RESULTS = Path(os.environ.get("NR_OUT") or Path(__file__).resolve().parent / "results")
SEED = int(os.environ.get("NR_SEED", "0"))  # neural model seed (data split seed stays 0)
FIXED_CONFIG = os.environ.get("NR_FIXED_CONFIG") == "1"  # skip the grid: init 0.3, lr 1e-2 (the validation-selected config)
B = 200
ALPHA = 0.10


def main(tests_passed: int | None = None, tests_defined: int | None = None) -> None:
    RESULTS.mkdir(parents=True, exist_ok=True)
    wall = time.time()
    splits, info = load_splits()
    train, val, test = splits["train"], splits["val"], splits["test"]
    device = "cpu"
    t0 = time.time()
    candidates = []
    grid = [(0.3, 1e-2)] if FIXED_CONFIG else [(s, l) for s in (0.3, 0.05) for l in (5e-3, 1e-2)]
    for init_scale, lr in grid:
        if True:  # (kept for a flat diff)
            cand_net, cand_info = train_neural(train, val, seed=SEED, device=device, init_scale=init_scale, lr=lr)
            candidates.append((cand_info["best_val_loss"], cand_net, cand_info))
            print("config", init_scale, lr, cand_info["best_val_loss"], cand_info["epochs_run"], flush=True)
    _, net, fit_info = min(candidates, key=lambda c: c[0])  # chosen on the validation fold only
    fit_info["selection_grid"] = [{"init_scale": c[2]["init_scale"], "lr": c[2]["lr"], "val_loss": c[2]["best_val_loss"], "epochs": c[2]["epochs_run"]} for c in candidates]
    neural_seconds = time.time() - t0
    t0 = time.time()
    base = train_baselines(train, val, test)
    base_seconds = time.time() - t0
    preds = {"neural": {h: {"val": predict_neural(net, val.x)[:, k], "test": predict_neural(net, test.x)[:, k]} for k, h in enumerate(HEADS)}, **base}

    mults_all = bootstrap_multipliers(test.cluster, test.stratum, B, seed=1)
    table_risk = []
    for model, per_head in preds.items():
        for k, head in enumerate(HEADS):
            keep = ~np.isnan(test.y[:, k])
            row = evaluate_head(test.y[keep, k], per_head[head]["test"][keep], test.w[keep], test.asian[keep],
                                test.cluster[keep], test.stratum[keep], mults_all[:, keep])
            table_risk.append({"model": model, "head": head, **row})
            print(model, head, round(row["auroc"], 3), flush=True)

    # (name, target rows, calibration source). time: val fold -> all 2015-18. subgroup (pure): non-Asian 2015-18 -> Asian 2015-18
    # (same period, model not trained on either). subgroup_plus_time: val fold -> Asian 2015-18 (confounded with time).
    shifts = {
        "time": ("val", np.ones(len(test.y), dtype=bool)),
        "subgroup": ("test_nonasian", test.asian == 1),
        "subgroup_plus_time": ("val", test.asian == 1),
    }
    table_transport = []
    for shift, (cal_source, subset) in shifts.items():
        for k, head in enumerate(HEADS):
            keep_t = subset & ~np.isnan(test.y[:, k])
            keep_v = ~np.isnan(val.y[:, k])
            cols = np.flatnonzero(np.array([f not in EXCLUDED[head] for f in _features()]))
            p = preds["neural"][head]
            if cal_source == "val":
                cal_y, cal_p, cal_x = val.y[keep_v, k], p["val"][keep_v], val.x[keep_v][:, cols]
            else:
                keep_c = (test.asian == 0) & ~np.isnan(test.y[:, k])
                cal_y, cal_p, cal_x = test.y[keep_c, k], p["test"][keep_c], test.x[keep_c][:, cols]
            row = audit_shift(
                cal_y=cal_y, cal_p=cal_p, cal_x=cal_x,
                tgt_y=test.y[keep_t, k], tgt_p=p["test"][keep_t], tgt_x=test.x[keep_t][:, cols], tgt_w=test.w[keep_t],
                tgt_cluster=test.cluster[keep_t], tgt_stratum=test.stratum[keep_t], mults=mults_all[:, keep_t],
                alpha=ALPHA, seed=7 + k,
            )
            table_transport.append({"shift": shift, "head": head, "model": "neural", "calibration_source": cal_source, "underpowered_under_100_events": bool(row["n_target_events"] < 100), "n_calibration": int(len(cal_y)), **row})
            print(shift, head, round(row["set_coverage"], 3), round(row["set_coverage_after_weighted_conformal"], 3), flush=True)

    scalars = {
        "monotone_constraints": {h: {n: ("increasing" if d > 0 else "decreasing") for n, d in MONOTONE[h].items()} for h in HEADS},
        "excluded_variables": EXCLUDED,
        "kidney_label_definition": KIDNEY_LABEL_DEFINITION,
        "label_definitions": LABEL_NOTES,
        "imputation": info["imputation"],
        "n_train": info["n_train"], "n_val": info["n_val"], "n_test": info["n_test"],
        "bootstrap_replicates": B,
        "clipping_bound": {"density_ratio_lower": RATIO_LOW, "density_ratio_upper": RATIO_HIGH},
        "alpha": ALPHA,
        "device": f"{device} (torch {torch.__version__}, 4 threads)",
        "training_seconds": {"neural": round(neural_seconds, 1), "xgboost_and_logistic": round(base_seconds, 1)},
        "neural_fit": fit_info,
        "tests_passed": tests_passed, "tests_defined": tests_defined,
        "variant": {"NR_MISS_IND": os.environ.get("NR_MISS_IND"), "NR_NO_MONOTONE": os.environ.get("NR_NO_MONOTONE"), "NR_BRIDGE_CREAT": os.environ.get("NR_BRIDGE_CREAT"), "NR_SEED": SEED, "NR_NO_LEAK": os.environ.get("NR_NO_LEAK"), "NR_SPLIT_SEED": os.environ.get("NR_SPLIT_SEED"), "fixed_config": FIXED_CONFIG},
        "run_date": datetime.date.today().isoformat(),
        "total_seconds": round(time.time() - wall, 1),
    }
    out = {"table_risk": table_risk, "table_transport": table_transport, "scalars": scalars}
    (RESULTS / "risk_results.json").write_text(json.dumps(out, indent=2, default=float), encoding="utf-8")
    print("wrote", RESULTS / "risk_results.json")


def _features() -> tuple[str, ...]:
    from .data import FEATURES
    return FEATURES


if __name__ == "__main__":
    args = [int(a) for a in sys.argv[1:3]]
    main(*(args if len(args) == 2 else (None, None)))
