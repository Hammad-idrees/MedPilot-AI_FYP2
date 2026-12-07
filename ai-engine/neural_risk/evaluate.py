"""Weighted metrics and the Rao-Wu rescaled bootstrap of TEST metrics (no refits)."""
from __future__ import annotations

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score

EPS = 1e-6


def logit_of(p: np.ndarray) -> np.ndarray:
    p = np.clip(p, EPS, 1 - EPS)
    return np.log(p / (1 - p))


def wauroc(y: np.ndarray, p: np.ndarray, w: np.ndarray) -> float:
    if y.min() == y.max():
        return float("nan")
    return float(roc_auc_score(y, p, sample_weight=w))


def wbrier(y: np.ndarray, p: np.ndarray, w: np.ndarray) -> float:
    return float(np.average((p - y) ** 2, weights=w))


def calibration(y: np.ndarray, p: np.ndarray, w: np.ndarray) -> tuple[float, float]:
    """Weighted logistic recalibration y ~ a + b*logit(p): returns (slope b, intercept a)."""
    if y.min() == y.max():
        return float("nan"), float("nan")
    z = logit_of(p)[:, None]
    fit = LogisticRegression(C=1e9, max_iter=500).fit(z, y, sample_weight=w / w.mean())
    return float(fit.coef_[0, 0]), float(fit.intercept_[0])


def rao_wu_multipliers(cluster: np.ndarray, stratum: np.ndarray, rng: np.random.Generator) -> np.ndarray:
    """One Rao-Wu replicate: per stratum with n_h PSUs draw n_h-1 PSUs with replacement, multiplier n_h/(n_h-1) * count.
    Strata with a single PSU keep multiplier 1. Returns multiplier per row."""
    mult = np.ones(len(cluster))
    for h in np.unique(stratum):
        rows = np.flatnonzero(stratum == h)
        psus = np.unique(cluster[rows])
        n = len(psus)
        if n < 2:
            continue
        draws = rng.choice(n, size=n - 1, replace=True)
        counts = np.bincount(draws, minlength=n) * n / (n - 1)
        lookup = dict(zip(psus, counts))
        mult[rows] = [lookup[c] for c in cluster[rows]]
    return mult


def bootstrap_multipliers(cluster: np.ndarray, stratum: np.ndarray, replicates: int, seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    return np.stack([rao_wu_multipliers(cluster, stratum, rng) for _ in range(replicates)])


def interval(values: np.ndarray, level: float = 0.95) -> list[float]:
    values = values[~np.isnan(values)]
    if len(values) == 0:
        return [float("nan"), float("nan")]
    lo, hi = np.quantile(values, [(1 - level) / 2, 1 - (1 - level) / 2])
    return [float(lo), float(hi)]


def evaluate_head(y, p, w, asian, cluster, stratum, mults) -> dict:
    """Point metrics and Rao-Wu 95% intervals on rows with a label. `mults` is [B, n_rows_all] and is subset by caller."""
    point_slope, point_intercept = calibration(y, p, w)
    asian_mask = asian == 1
    result = {
        "auroc": wauroc(y, p, w),
        "calibration_slope": point_slope,
        "calibration_intercept": point_intercept,
        "brier": wbrier(y, p, w),
        "auroc_asian": wauroc(y[asian_mask], p[asian_mask], w[asian_mask]),
        "n": int(len(y)),
        "prevalence_weighted": float(np.average(y, weights=w)),
    }
    reps = {"auroc": [], "slope": [], "intercept": [], "brier": [], "auroc_asian": []}
    for m in mults:
        wb = w * m
        reps["auroc"].append(wauroc(y, p, wb))
        s, a = calibration(y, p, wb)
        reps["slope"].append(s)
        reps["intercept"].append(a)
        reps["brier"].append(wbrier(y, p, wb))
        reps["auroc_asian"].append(wauroc(y[asian_mask], p[asian_mask], wb[asian_mask]))
    result["auroc_ci"] = interval(np.array(reps["auroc"]))
    result["calibration_slope_ci"] = interval(np.array(reps["slope"]))
    result["calibration_intercept_ci"] = interval(np.array(reps["intercept"]))
    result["brier_ci"] = interval(np.array(reps["brier"]))
    result["auroc_asian_ci"] = interval(np.array(reps["auroc_asian"]))
    return result
