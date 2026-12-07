"""Calibration and discrimination metrics for the full run: AUROC, slope, intercept, Brier, ECE, log-loss (survey-weighted)."""
from __future__ import annotations

import numpy as np

from .evaluate import calibration, interval, wauroc, wbrier

ECE_BINS = 10


def wece(y: np.ndarray, p: np.ndarray, w: np.ndarray, bins: int = ECE_BINS) -> float:
    """Expected calibration error: weighted-equal-mass bins of the predicted risk; sum_b share_b * |observed_b - mean predicted_b|.
    Equal-mass (not equal-width) bins because the heart head has ~6% prevalence and equal-width bins would be nearly empty."""
    order = np.argsort(p, kind="stable")
    y, p, w = y[order], p[order], w[order]
    cum = np.cumsum(w) / w.sum()
    edges = np.minimum((cum * bins - 1e-12).astype(int), bins - 1)
    total = 0.0
    for b in range(bins):
        m = edges == b
        if m.any():
            share = w[m].sum() / w.sum()
            total += share * abs(np.average(y[m], weights=w[m]) - np.average(p[m], weights=w[m]))
    return float(total)


def wlogloss(y: np.ndarray, p: np.ndarray, w: np.ndarray) -> float:
    p = np.clip(p, 1e-6, 1 - 1e-6)
    return float(np.average(-(y * np.log(p) + (1 - y) * np.log(1 - p)), weights=w))


def point_metrics(y, p, w, asian=None) -> dict:
    slope, intercept = calibration(y, p, w)
    out = {"auroc": wauroc(y, p, w), "calibration_slope": slope, "calibration_intercept": intercept,
           "brier": wbrier(y, p, w), "ece": wece(y, p, w), "logloss": wlogloss(y, p, w)}
    if asian is not None:
        a = asian == 1
        out["auroc_asian"] = wauroc(y[a], p[a], w[a])
    return out


METRIC_KEYS = ("auroc", "calibration_slope", "calibration_intercept", "brier", "ece", "auroc_asian")


def replicate_metrics(y, p, w, asian, mult) -> dict:
    return point_metrics(y, p, w * mult, asian)


def summarise_replicates(reps: list[dict]) -> dict:
    return {k: interval(np.array([r[k] for r in reps])) for k in METRIC_KEYS}
