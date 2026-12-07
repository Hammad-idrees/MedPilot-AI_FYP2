"""Transport audit: split conformal sets, weighted conformal (density ratio), intercept/slope recalibration."""
from __future__ import annotations

import numpy as np
from sklearn.linear_model import LogisticRegression

from .evaluate import calibration, interval, logit_of

RATIO_LOW, RATIO_HIGH = 0.05, 20.0  # density-ratio clipping bound (document in results)


def true_class_scores(y: np.ndarray, p: np.ndarray) -> np.ndarray:
    """Nonconformity = 1 - probability assigned to the TRUE class."""
    return np.where(y == 1, 1 - p, p)


def conformal_quantile(scores: np.ndarray, alpha: float) -> float:
    n = len(scores)
    level = min(1.0, np.ceil((n + 1) * (1 - alpha)) / n)
    return float(np.quantile(scores, level, method="higher"))


def covered(y: np.ndarray, p: np.ndarray, q) -> np.ndarray:
    """Whether the true class lies in the set {c : 1 - p_c <= q}. q may be a scalar or per-row."""
    return (true_class_scores(y, p) <= q).astype(float)


def weighted_conformal_quantiles(cal_scores: np.ndarray, cal_ratio: np.ndarray, test_ratio: np.ndarray, alpha: float) -> np.ndarray:
    """Tibshirani et al. (2019): per test point, weighted (1-alpha) quantile of cal scores with mass w(x_test) at +inf."""
    order = np.argsort(cal_scores)
    s, w = cal_scores[order], cal_ratio[order]
    cum, total = np.cumsum(w), w.sum()
    target = (1 - alpha) * (total + test_ratio)
    idx = np.searchsorted(cum, target, side="left")
    out = np.where(idx >= len(s), np.inf, s[np.minimum(idx, len(s) - 1)])
    return out


def density_ratio(x_cal: np.ndarray, x_target: np.ndarray, x_eval: np.ndarray | None = None, seed: int = 0) -> tuple[np.ndarray, np.ndarray]:
    """Cross-fitted density ratio. Classifier cal(0) vs target(1); r(x) = p/(1-p) * n_cal/n_target, clipped.
    2-fold cross-fitting: every cal and target row is scored by a classifier that did NOT see that row.
    Returns (ratio_cal, ratio_target); x_eval is ignored (kept for call compatibility)."""
    rng = np.random.default_rng(seed)
    fold_c, fold_t = rng.integers(0, 2, len(x_cal)), rng.integers(0, 2, len(x_target))
    r_cal, r_tgt = np.zeros(len(x_cal)), np.zeros(len(x_target))
    scale = len(x_cal) / len(x_target)
    for f in (0, 1):
        x = np.vstack([x_cal[fold_c != f], x_target[fold_t != f]])
        z = np.r_[np.zeros((fold_c != f).sum()), np.ones((fold_t != f).sum())]
        clf = LogisticRegression(C=1.0, max_iter=1000).fit(x, z)
        for rows, fold, out in ((x_cal, fold_c, r_cal), (x_target, fold_t, r_tgt)):
            p = np.clip(clf.predict_proba(rows[fold == f])[:, 1], 1e-6, 1 - 1e-6)
            out[fold == f] = p / (1 - p) * scale
    return np.clip(r_cal, RATIO_LOW, RATIO_HIGH), np.clip(r_tgt, RATIO_LOW, RATIO_HIGH)


def set_size_stats(p: np.ndarray, q) -> dict:
    """Binary prediction set {c : 1 - p_c <= q}: fraction of rows with set {0,1}, singleton, empty; mean size."""
    in1, in0 = (1 - p) <= q, p <= q
    size = in1.astype(int) + in0.astype(int)
    return {"frac_both": float(np.mean(size == 2)), "frac_singleton": float(np.mean(size == 1)),
            "frac_empty": float(np.mean(size == 0)), "mean_size": float(size.mean())}


def wmean(v: np.ndarray, w: np.ndarray) -> float:
    return float(np.average(v, weights=w))


def boot_wmean(v: np.ndarray, w: np.ndarray, mults: np.ndarray) -> np.ndarray:
    return np.array([np.average(v, weights=w * m) for m in mults])


def audit_shift(*, cal_y, cal_p, cal_x, tgt_y, tgt_p, tgt_x, tgt_w, tgt_cluster, tgt_stratum, mults, alpha: float, seed: int,
                n_recal_splits: int = 20) -> dict:
    """All transport quantities for one head and one shifted target set (labelled rows only)."""
    q = conformal_quantile(true_class_scores(cal_y, cal_p), alpha)
    cov_flags = covered(tgt_y, tgt_p, q)
    cov = wmean(cov_flags, tgt_w)

    mean_pred, prevalence = wmean(tgt_p, tgt_w), wmean(tgt_y, tgt_w)
    boot = boot_wmean(tgt_p, tgt_w, mults)
    lo, hi = np.quantile(boot, [alpha / 2, 1 - alpha / 2])

    r_cal, r_tgt = density_ratio(cal_x, tgt_x, seed=seed)
    wq = weighted_conformal_quantiles(true_class_scores(cal_y, cal_p), r_cal, r_tgt, alpha)
    wcov_flags = covered(tgt_y, tgt_p, wq)

    recal = _recalibration_coverage(tgt_y, tgt_p, tgt_w, tgt_cluster, alpha, seed, n_recal_splits)
    return {
        "set_coverage": cov,
        "set_coverage_ci95": interval(boot_wmean(cov_flags, tgt_w, mults)),
        "conformal_quantile": q,
        "set_size_plain": set_size_stats(tgt_p, q),
        "set_size_weighted_conformal": set_size_stats(tgt_p, wq),
        "n_target_events": int(tgt_y.sum()),
        "set_coverage_after_weighted_conformal": wmean(wcov_flags, tgt_w),
        "set_coverage_after_weighted_conformal_ci95": interval(boot_wmean(wcov_flags, tgt_w, mults)),
        "n_infinite_quantiles": int(np.isinf(wq).sum()),
        "density_ratio_range_clipped": [float(r_tgt.min()), float(r_tgt.max())],
        "density_ratio_fraction_clipped": float(np.mean((r_tgt <= RATIO_LOW + 1e-12) | (r_tgt >= RATIO_HIGH - 1e-12))),
        "bootstrap_interval": [float(lo), float(hi)],
        "bootstrap_interval_covers": bool(lo <= prevalence <= hi),
        "mean_predicted_risk": mean_pred,
        "observed_prevalence": prevalence,
        "n_target": int(len(tgt_y)),
        **recal,
    }


def _recalibration_coverage(y, p, w, cluster, alpha, seed, splits) -> dict:
    """Recalibrate (slope+intercept) on a random half of the target PSUs, conformal-calibrate on the same half,
    evaluate coverage on the other half. Mean over random PSU splits. Null when a half has < 10 events or non-events."""
    rng = np.random.default_rng(seed)
    clusters = np.unique(cluster)
    rep_cov, base_cov = [], []
    for _ in range(splits):
        half = set(rng.choice(clusters, size=len(clusters) // 2, replace=False))
        in_a = np.array([c in half for c in cluster])
        ya, yb = y[in_a], y[~in_a]
        if min(ya.sum(), (1 - ya).sum()) < 10 or len(yb) == 0:
            continue
        slope, intercept = calibration(ya, p[in_a], w[in_a])
        pa = _apply(p[in_a], slope, intercept)
        pb = _apply(p[~in_a], slope, intercept)
        qa = conformal_quantile(true_class_scores(ya, pa), alpha)
        rep_cov.append(wmean(covered(yb, pb, qa), w[~in_a]))
        # same half-B evaluation without recalibration, conformal threshold from the ORIGINAL (source) scores is not
        # available here, so compare against the half-A uncalibrated threshold:
        qa0 = conformal_quantile(true_class_scores(ya, p[in_a]), alpha)
        base_cov.append(wmean(covered(yb, p[~in_a], qa0), w[~in_a]))
    if not rep_cov:
        return {"coverage_after_recalibration": None, "coverage_target_calibrated_no_recal": None, "recalibration_splits_used": 0}
    return {
        "coverage_after_recalibration": float(np.mean(rep_cov)),
        "coverage_after_recalibration_sd_over_splits": float(np.std(rep_cov)),
        "coverage_target_calibrated_no_recal": float(np.mean(base_cov)),
        "recalibration_splits_used": len(rep_cov),
    }


def _apply(p: np.ndarray, slope: float, intercept: float) -> np.ndarray:
    return 1 / (1 + np.exp(-(intercept + slope * logit_of(p))))
