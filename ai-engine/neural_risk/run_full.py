"""Full-spec run: neural ensemble (GPU), Rao-Wu rescaled-bootstrap REFITS, ECE/slope, baselines, transport audit,
disease-mix label-shift correction and the Pima-to-NHANES shift.

    python -m neural_risk.run_full                 # headline run -> results/full/risk_results_full.json
    NR_LIGHT=1 NR_OUT=... python -m neural_risk.run_full   # no refits/transport/Pima (used for the variant and split-seed sweeps)

Environment switches (all default off): NR_NO_MONOTONE, NR_MISS_IND, NR_BRIDGE_CREAT, NR_NO_LEAK, NR_SPLIT_SEED (see data.py),
NR_MEMBERS (ensemble size, default 5), NR_REFIT_B (default 200), NR_LIGHT, NR_OUT, NR_GRID (set to 0 to reuse selected_config.json).
"""
from __future__ import annotations

import datetime
import itertools
import json
import os
import time
from pathlib import Path

import numpy as np
import torch

from .baselines_full import fit_crosscheck, fit_xgb_logit
from .data import EXCLUDED, FEATURES, HEADS, LABEL_NOTES, MONOTONE, allowed_mask, load_splits, sign_matrix
from .ensemble import ensemble_mean, fit_chunked, fit_stacked, pick_device, predict_members
from .evaluate import bootstrap_multipliers, interval
from .labelshift import label_shift_audit, mix_weights
from .metrics_full import METRIC_KEYS, point_metrics, replicate_metrics, summarise_replicates
from .pima import run_pima_shift
from .transport import RATIO_HIGH, RATIO_LOW, audit_shift, conformal_quantile, covered, true_class_scores

HERE = Path(__file__).resolve().parent
OUT = Path(os.environ.get("NR_OUT") or HERE / "results" / "full")
LIGHT = os.environ.get("NR_LIGHT") == "1"
MEMBERS = int(os.environ.get("NR_MEMBERS", "5"))
REFIT_B = int(os.environ.get("NR_REFIT_B", "200"))
RUN_GRID = os.environ.get("NR_GRID", "1") != "0"
SELECTED_FILE = HERE / "results" / "full" / "selected_config.json"
B = 200
ALPHA = 0.10
MIX_TARGETS = (0.5, 2.0, 4.0)  # multiples of the source prevalence for the synthetic disease-mix shift
MODELS = ("neural", "xgboost", "logistic", "crosscheck")
GRID = {"hidden": (8, 16, 32), "init_scale": (0.3, 0.05), "lr": (1e-2,), "weight_decay": (1e-5, 1e-4, 1e-3)}


def log(*a) -> None:
    print(time.strftime("%H:%M:%S"), *a, flush=True)


def fit_kwargs(cfg: dict, device: str) -> dict:
    return {"allowed": allowed_mask(), "sign": sign_matrix(), "device": device, **{k: cfg[k] for k in ("hidden", "init_scale", "lr", "weight_decay")}}


def select_config(train, val, device: str) -> tuple[dict, list[dict]]:
    """18-point grid on the validation fold only (mean validation loss over 3 selection seeds that are not used afterwards)."""
    rows = []
    for hidden, init, lr, wd in itertools.product(GRID["hidden"], GRID["init_scale"], GRID["lr"], GRID["weight_decay"]):
        cfg = {"hidden": hidden, "init_scale": init, "lr": lr, "weight_decay": wd}
        r = fit_stacked(train.x, train.y, train.w, val.x, val.y, val.w, member_seeds=[100, 101, 102], **fit_kwargs(cfg, device))
        rows.append({**cfg, "val_loss_mean": float(r.best_val_loss.mean()), "val_loss_sd": float(r.best_val_loss.std()),
                     "best_epochs": r.epochs.tolist(), "seconds": round(r.seconds, 1)})
        log("grid", cfg, round(rows[-1]["val_loss_mean"], 5), f"{r.seconds:.0f}s")
    best = min(rows, key=lambda r: r["val_loss_mean"])
    return {k: best[k] for k in ("hidden", "init_scale", "lr", "weight_decay")}, rows


def neural_predict(nets, x) -> np.ndarray:
    """[E_total, n, heads] member probabilities over a list of stacked nets."""
    return np.concatenate([predict_members(n, x) for n in nets], axis=0)


def head_rows(split, k):
    return ~np.isnan(split.y[:, k])


def metric_table(preds: dict, test, mults_all) -> list[dict]:
    table = []
    for model, per_head in preds.items():
        for k, head in enumerate(HEADS):
            keep = head_rows(test, k)
            y, p, w, a = test.y[keep, k], per_head[head]["test"][keep], test.w[keep], test.asian[keep]
            reps = [replicate_metrics(y, p, w, a, m) for m in mults_all[:, keep]]
            table.append({"model": model, "head": head, **point_metrics(y, p, w, a), "n": int(keep.sum()),
                          "prevalence_weighted": float(np.average(y, weights=w)), "ci95_test_sampling_only": summarise_replicates(reps)})
            log("metrics", model, head, round(table[-1]["auroc"], 3), round(table[-1]["ece"], 4))
    return table


def refit_bootstrap(train, val, test, cfg, device, mults_test, B_refit) -> tuple[dict, dict]:
    """Rao-Wu rescaled bootstrap with REFITS: draw training-PSU multipliers, refit every model, evaluate with an independent test
    multiplier draw. Returns (per-model replicate predictions {model: {head: (val [B,nv], test [B,nt])}}, timings)."""
    mult_train = bootstrap_multipliers(train.cluster, train.stratum, B_refit, seed=3)
    w_train = train.w[None] * mult_train  # [B, n_train]
    rep = {m: {h: ([], []) for h in HEADS} for m in MODELS}
    timings = {}
    t0 = time.time()
    seeds = [10_000 + b * MEMBERS + e for b in range(B_refit) for e in range(MEMBERS)]
    w_members = np.repeat(w_train, MEMBERS, axis=0)  # member (b, e) uses replicate b's weights
    nets, fits = fit_chunked(train.x, train.y, w_members, val.x, val.y, val.w, member_seeds=seeds, chunk=100, **fit_kwargs(cfg, device))
    pv, pt = neural_predict(nets, val.x), neural_predict(nets, test.x)
    for b in range(B_refit):
        sl = slice(b * MEMBERS, (b + 1) * MEMBERS)
        mv, mt = pv[sl].mean(0), pt[sl].mean(0)
        for k, h in enumerate(HEADS):
            rep["neural"][h][0].append(mv[:, k])
            rep["neural"][h][1].append(mt[:, k])
    timings["neural_refits_seconds"] = round(time.time() - t0, 1)
    log("neural refits done", timings["neural_refits_seconds"], "s;", len(seeds), "networks")
    t0 = time.time()
    for b in range(B_refit):
        bl = fit_xgb_logit(train, val, test, w_train=w_train[b])
        cc = fit_crosscheck(train, val, test, w_train=w_train[b])
        for h in HEADS:
            for m, src in (("xgboost", bl["xgboost"]), ("logistic", bl["logistic"]), ("crosscheck", cc)):
                rep[m][h][0].append(src[h]["val"])
                rep[m][h][1].append(src[h]["test"])
        if b % 50 == 0:
            log("baseline refit", b)
    timings["baseline_refits_seconds"] = round(time.time() - t0, 1)
    return {m: {h: (np.stack(v), np.stack(t)) for h, (v, t) in per.items()} for m, per in rep.items()}, timings


def refit_intervals(rep, val, test, mults_test, point_table) -> None:
    """Attach refit-based 95% intervals (training + test sampling) and the time-shift coverage interval to the metric table."""
    for row in point_table:
        m, h = row["model"], row["head"]
        k = HEADS.index(h)
        pv_all, pt_all = rep[m][h]
        keep_t, keep_v = head_rows(test, k), head_rows(val, k)
        y, w, a = test.y[keep_t, k], test.w[keep_t], test.asian[keep_t]
        reps, cover = [], []
        for b in range(pt_all.shape[0]):
            p = pt_all[b][keep_t]
            reps.append(replicate_metrics(y, p, w, a, mults_test[b][keep_t]))
            q = conformal_quantile(true_class_scores(val.y[keep_v, k], pv_all[b][keep_v]), ALPHA)
            cover.append(float(np.average(covered(y, p, q), weights=w * mults_test[b][keep_t])))
        row["ci95_refit_train_and_test_sampling"] = summarise_replicates(reps)
        row["time_shift_set_coverage_ci95_refit"] = interval(np.array(cover))
        row["refit_sd"] = {key: float(np.nanstd([r[key] for r in reps])) for key in METRIC_KEYS}


def transport_tables(preds, val, test, mults_all) -> list[dict]:
    shifts = {"time": ("val", np.ones(len(test.y), dtype=bool)), "subgroup": ("test_nonasian", test.asian == 1), "subgroup_plus_time": ("val", test.asian == 1)}
    table = []
    for model in ("neural", "xgboost", "logistic"):
        for shift, (cal_source, subset) in shifts.items():
            for k, head in enumerate(HEADS):
                keep_t, keep_v = subset & head_rows(test, k), head_rows(val, k)
                cols = np.array([FEATURES.index(f) for f in FEATURES if f not in EXCLUDED[head]])
                p = preds[model][head]
                if cal_source == "val":
                    cal_y, cal_p, cal_x = val.y[keep_v, k], p["val"][keep_v], val.x[keep_v][:, cols]
                else:
                    keep_c = (test.asian == 0) & head_rows(test, k)
                    cal_y, cal_p, cal_x = test.y[keep_c, k], p["test"][keep_c], test.x[keep_c][:, cols]
                row = audit_shift(cal_y=cal_y, cal_p=cal_p, cal_x=cal_x, tgt_y=test.y[keep_t, k], tgt_p=p["test"][keep_t], tgt_x=test.x[keep_t][:, cols],
                                  tgt_w=test.w[keep_t], tgt_cluster=test.cluster[keep_t], tgt_stratum=test.stratum[keep_t], mults=mults_all[:, keep_t],
                                  alpha=ALPHA, seed=7 + k)
                table.append({"shift": shift, "head": head, "model": model, "calibration_source": cal_source,
                              "underpowered_under_100_events": bool(row["n_target_events"] < 100), "n_calibration": int(len(cal_y)), **row})
        log("transport done", model)
    return table


def label_shift_tables(preds, val, test, mults_all) -> list[dict]:
    """Two families. `time_*`: calibrate on the 2011-14 validation fold, target = 2015-18 (disease mix reweighted; the period
    shift is still present, so label shift is only part of it). `pure_*`: calibrate on a random half of the 2015-18 PSUs, target = the
    other half reweighted by class, so P(x|y) is the same and only the disease mix changes (the assumption label-shift methods need)."""
    rows = []
    rng = np.random.default_rng(5)
    clusters = np.unique(test.cluster)
    half = set(rng.choice(clusters, size=len(clusters) // 2, replace=False))
    in_a = np.array([c in half for c in test.cluster])
    for model in ("neural", "xgboost", "logistic"):
        for k, head in enumerate(HEADS):
            lab = head_rows(test, k)
            keep_t, keep_v = lab, head_rows(val, k)
            p_test, p_val = preds[model][head]["test"], preds[model][head]["val"]
            y, p, w, m = test.y[keep_t, k], p_test[keep_t], test.w[keep_t], mults_all[:, keep_t]
            src_prev = float(np.average(val.y[keep_v, k], weights=val.w[keep_v]))
            scenarios = [(f"time_{n}", (val.y[keep_v, k], p_val[keep_v], val.w[keep_v]), (y, p, wt, m))
                         for n, wt in [("natural", w)] + [(f"mix_x{f:g}", mix_weights(y, w, min(0.9, src_prev * f))) for f in MIX_TARGETS]]
            ca, tb = lab & in_a, lab & ~in_a
            cal_a = (test.y[ca, k], p_test[ca], test.w[ca])
            prev_a = float(np.average(cal_a[0], weights=cal_a[2]))
            yb, pb, wb, mb = test.y[tb, k], p_test[tb], test.w[tb], mults_all[:, tb]
            scenarios += [(f"pure_{n}", cal_a, (yb, pb, wt, mb))
                          for n, wt in [("natural", wb)] + [(f"mix_x{f:g}", mix_weights(yb, wb, min(0.9, prev_a * f))) for f in MIX_TARGETS]]
            for name, (cy, cp, cw), (ty, tp, tw, tm) in scenarios:
                rows.append({"model": model, "head": head, "scenario": name,
                             **label_shift_audit(cal_y=cy, cal_p=cp, cal_w=cw, tgt_y=ty, tgt_p=tp, tgt_w=tw, mults=tm, alpha=ALPHA)})
    return rows


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    wall = time.time()
    device = pick_device()
    splits, info = load_splits()
    train, val, test = splits["train"], splits["val"], splits["test"]
    log("device", device, torch.cuda.get_device_name(0) if device == "cuda" else "", "| train/val/test", info["n_train"], info["n_val"], info["n_test"])
    timings: dict = {}
    t0 = time.time()
    if RUN_GRID and not LIGHT:
        cfg, grid_rows = select_config(train, val, device)
        SELECTED_FILE.parent.mkdir(parents=True, exist_ok=True)
        SELECTED_FILE.write_text(json.dumps({"config": cfg, "grid": grid_rows}, indent=2), encoding="utf-8")
    else:
        cfg, grid_rows = json.loads(SELECTED_FILE.read_text(encoding="utf-8"))["config"], None
    timings["config_selection_seconds"] = round(time.time() - t0, 1)
    log("selected", cfg)

    t0 = time.time()
    fit = fit_stacked(train.x, train.y, train.w, val.x, val.y, val.w, member_seeds=list(range(MEMBERS)), **fit_kwargs(cfg, device))
    timings["final_ensemble_seconds"] = round(time.time() - t0, 1)
    members_val, members_test = predict_members(fit.net, val.x), predict_members(fit.net, test.x)
    t0 = time.time()
    base, crosscheck = fit_xgb_logit(train, val, test), fit_crosscheck(train, val, test)
    timings["baselines_seconds"] = round(time.time() - t0, 1)
    ens_val, ens_test = ensemble_mean(members_val), ensemble_mean(members_test)
    preds = {"neural": {h: {"val": ens_val[:, k], "test": ens_test[:, k]} for k, h in enumerate(HEADS)}, **base, "crosscheck": crosscheck}

    mults_all = bootstrap_multipliers(test.cluster, test.stratum, B, seed=1)
    table = metric_table(preds, test, mults_all)

    per_member = []
    for e in range(MEMBERS):
        for k, h in enumerate(HEADS):
            keep = head_rows(test, k)
            per_member.append({"member_seed": e, "head": h, "val_loss_total_over_heads": float(fit.best_val_loss[e]), "best_epoch": int(fit.epochs[e]),
                               **point_metrics(test.y[keep, k], members_test[e][keep, k], test.w[keep], test.asian[keep])})
    member_summary = {h: {key: {"mean": float(np.mean([r[key] for r in per_member if r["head"] == h])), "sd": float(np.std([r[key] for r in per_member if r["head"] == h]))}
                          for key in ("auroc", "calibration_slope", "ece", "brier")} for h in HEADS}

    out = {"table_risk": table, "per_member": per_member, "per_member_summary": member_summary}
    transport = label_rows = pima = None
    if not LIGHT:
        rep, refit_timings = refit_bootstrap(train, val, test, cfg, device, mults_all, REFIT_B)
        timings.update(refit_timings)
        mults_test_refit = bootstrap_multipliers(test.cluster, test.stratum, REFIT_B, seed=2)
        refit_intervals(rep, val, test, mults_test_refit, table)
        t0 = time.time()
        transport = transport_tables(preds, val, test, mults_all)
        label_rows = label_shift_tables(preds, val, test, mults_all)
        pima = run_pima_shift(test, info["scaler"], mults_all, MEMBERS, device, ALPHA)
        timings["transport_label_shift_pima_seconds"] = round(time.time() - t0, 1)
        out.update({"table_transport": transport, "table_label_shift": label_rows, "pima_to_nhanes": pima})

    out["scalars"] = {
        "monotone_constraints": {h: {n: ("increasing" if d > 0 else "decreasing") for n, d in MONOTONE[h].items()} for h in HEADS},
        "excluded_variables": EXCLUDED, "label_definitions": LABEL_NOTES, "n_train": info["n_train"], "n_val": info["n_val"], "n_test": info["n_test"],
        "ensemble_members": MEMBERS, "ensemble_rule": "mean of member probabilities", "selected_config": cfg, "selection_grid_size": None if grid_rows is None else len(grid_rows),
        "final_fit": {**fit.config, "best_epoch_per_member": fit.epochs.tolist(), "val_loss_per_member": fit.best_val_loss.tolist(),
                      "val_loss_ensemble_total": None},
        "bootstrap": {"test_only_replicates": B, "refit_replicates": None if LIGHT else REFIT_B, "networks_refitted": None if LIGHT else REFIT_B * MEMBERS,
                      "scheme": "Rao-Wu rescaled bootstrap, n_h-1 PSUs drawn with replacement per stratum, multiplier n_h/(n_h-1) x count"},
        "ece": "10 equal-weight-mass bins of predicted risk, survey weighted", "alpha": ALPHA, "clipping_bound": {"density_ratio_lower": RATIO_LOW, "density_ratio_upper": RATIO_HIGH},
        "mix_shift_targets_as_multiples_of_source_prevalence": list(MIX_TARGETS),
        "device": f"{device} ({torch.cuda.get_device_name(0) if device == 'cuda' else 'cpu'}), torch {torch.__version__}",
        "timings_seconds": timings, "variant": {k: os.environ.get(k) for k in ("NR_NO_MONOTONE", "NR_MISS_IND", "NR_BRIDGE_CREAT", "NR_NO_LEAK", "NR_SPLIT_SEED")},
        "light": LIGHT, "run_date": datetime.date.today().isoformat(), "total_seconds": round(time.time() - wall, 1),
    }
    # ensemble validation loss (for the record: ensemble vs mean member)
    from .ensemble import _loss_per_member
    vloss = _loss_per_member(torch.logit(torch.as_tensor(ens_val[None], dtype=torch.float32).clamp(1e-6, 1 - 1e-6)), torch.as_tensor(val.y), torch.as_tensor(val.w / val.w.mean(), dtype=torch.float32))
    out["scalars"]["final_fit"]["val_loss_ensemble_total"] = float(vloss[0])
    (OUT / "risk_results_full.json").write_text(json.dumps(out, indent=2, default=float), encoding="utf-8")
    log("wrote", OUT / "risk_results_full.json", "total", out["scalars"]["total_seconds"], "s")


if __name__ == "__main__":
    main()
