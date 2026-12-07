"""Pima-to-NHANES diabetes shift for the neural additive risk model.

Source: the 768 Pima Indian women (WHO-criteria diabetes; risk_engine.datasets loader). The only inputs both sources record are
age, BMI and diastolic BP (Pima glucose is a 2-hour OGTT value and is excluded in the NHANES head anyway), so the Pima network is
the same monotone additive architecture on those three inputs (age and BMI non-decreasing), an ensemble of members, trained on 60%
of Pima, early-stopped on 20% and conformal-calibrated on the remaining 20% (stratified, fixed seed). Target: NHANES 2015-2018
women aged 21+, label = doctor-diagnosed diabetes (the neural diabetes label), survey-weighted, Rao-Wu intervals. NHANES inputs
are mapped back to raw units through the NHANES training scaler (none of the three is log-transformed) and re-standardised with
the Pima moments.
"""
from __future__ import annotations

import numpy as np
from sklearn.metrics import roc_auc_score
from sklearn.model_selection import train_test_split

from risk_engine.datasets import load_condition

from .data import FEATURES, Split
from .ensemble import ensemble_mean, fit_stacked, predict_members
from .labelshift import label_shift_audit
from .metrics_full import point_metrics, replicate_metrics, summarise_replicates
from .transport import audit_shift

PIMA_FEATURES = ("age", "bmi", "diastolicBp")
COLS = [FEATURES.index(n) for n in PIMA_FEATURES]


def pima_arrays() -> tuple[np.ndarray, np.ndarray, dict]:
    x, y = load_condition("diabetes")
    x = x[list(PIMA_FEATURES)].astype(float)
    med = x.median()
    x = x.fillna(med)
    mean, std = x.mean(), x.std()
    info = {"median": med.to_dict(), "mean": mean.to_dict(), "std": std.to_dict(), "n": int(len(y)), "prevalence": float(y.mean())}
    return ((x - mean) / std).to_numpy(np.float32), y.to_numpy(np.float32), info


def nhanes_in_pima_space(split: Split, scaler: dict, info: dict) -> np.ndarray:
    cols = []
    for name in PIMA_FEATURES:
        raw = split.x[:, FEATURES.index(name)] * scaler["std"][name] + scaler["mean"][name]
        cols.append((raw - info["mean"][name]) / info["std"][name])
    return np.stack(cols, axis=1).astype(np.float32)


def _place(a: np.ndarray) -> np.ndarray:
    """Put the 3 Pima columns at their positions in the full FEATURES layout (others stay zero and are masked)."""
    out = np.zeros((len(a), len(FEATURES)), np.float32)
    out[:, COLS] = a
    return out


def run_pima_shift(test: Split, nhanes_scaler: dict, mults_all: np.ndarray, members: int, device: str, alpha: float = 0.10, seed: int = 0) -> dict:
    x, y, info = pima_arrays()
    idx = np.arange(len(y))
    i_tr, i_rest = train_test_split(idx, test_size=0.4, stratify=y, random_state=seed)
    i_val, i_cal = train_test_split(i_rest, test_size=0.5, stratify=y[i_rest], random_state=seed)
    allowed = np.zeros((1, len(FEATURES)), np.float32)
    allowed[0, COLS] = 1
    sign = np.zeros_like(allowed)
    sign[0, FEATURES.index("age")] = 1
    sign[0, FEATURES.index("bmi")] = 1
    fit = fit_stacked(_place(x[i_tr]), y[i_tr][:, None], np.ones(len(i_tr)), _place(x[i_val]), y[i_val][:, None], np.ones(len(i_val)),
                      allowed=allowed, sign=sign, member_seeds=list(range(members)), hidden=8, init_scale=0.3, lr=1e-2,
                      weight_decay=1e-3, device=device, patience=60)
    p_cal = ensemble_mean(predict_members(fit.net, _place(x[i_cal])))[:, 0]
    x_t = _place(nhanes_in_pima_space(test, nhanes_scaler, info))
    p_all = predict_members(fit.net, x_t)
    p_t = ensemble_mean(p_all)[:, 0]
    keep = (~np.isnan(test.y[:, 0])) & (test.raw["age"].to_numpy() >= 21) & (test.raw["male"].to_numpy() == 0)
    ty, tw, tp, asian = test.y[keep, 0], test.w[keep], p_t[keep], test.asian[keep]
    mults = mults_all[:, keep]
    reps = [replicate_metrics(ty, tp, tw, asian, m) for m in mults]
    audit = audit_shift(cal_y=y[i_cal], cal_p=p_cal, cal_x=_place(x[i_cal])[:, COLS], tgt_y=ty, tgt_p=tp, tgt_x=x_t[keep][:, COLS], tgt_w=tw,
                        tgt_cluster=test.cluster[keep], tgt_stratum=test.stratum[keep], mults=mults, alpha=alpha, seed=11)
    shift = label_shift_audit(cal_y=y[i_cal], cal_p=p_cal, cal_w=np.ones(len(i_cal)), tgt_y=ty, tgt_p=tp, tgt_w=tw, mults=mults, alpha=alpha)
    return {
        "source": {**info, "n_train": int(len(i_tr)), "n_val": int(len(i_val)), "n_cal": int(len(i_cal)), "members": members,
                   "source_cal_auroc": float(roc_auc_score(y[i_cal], p_cal)), "inputs": list(PIMA_FEATURES),
                   "best_epoch_per_member": fit.epochs.tolist(), "val_loss_per_member": fit.best_val_loss.tolist()},
        "target": {"description": "NHANES 2015-2018 women aged 21+, label diabetesDx", "n": int(keep.sum()), "events": int(ty.sum()),
                   "prevalence_weighted": float(np.average(ty, weights=tw))},
        "metrics": point_metrics(ty, tp, tw, asian), "metrics_ci95": summarise_replicates(reps),
        "per_member_auroc": [point_metrics(ty, p_all[e][keep, 0], tw)["auroc"] for e in range(members)],
        "transport": audit, "label_shift": shift,
    }
