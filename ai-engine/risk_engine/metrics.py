"""Discrimination and calibration metrics, with bootstrap confidence intervals.

Calibration slope and intercept follow the usual definitions: the slope is the coefficient of the logit of the
predicted probability in a logistic regression of the outcome; the intercept (calibration-in-the-large) is the shift
needed on the logit scale, with the slope fixed at 1. A perfectly calibrated model has slope 1 and intercept 0.
"""
from __future__ import annotations

from typing import Callable

import numpy as np
from scipy.optimize import brentq
from scipy.special import expit
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import brier_score_loss, roc_auc_score

EPS = 1e-6
SHIFT_LIMIT = 20.0
RELIABILITY_BINS = 5
MIN_EVENTS_FOR_METRICS = 50  # below this, calibration and AUC estimates are too noisy to report


def logit(p: np.ndarray) -> np.ndarray:
    clipped = np.clip(np.asarray(p, dtype=float), EPS, 1 - EPS)
    return np.log(clipped / (1 - clipped))


def sigmoid(z: np.ndarray) -> np.ndarray:
    return expit(np.asarray(z, dtype=float))


def calibration_slope(y: np.ndarray, p: np.ndarray, weights: np.ndarray | None = None) -> float:
    model = LogisticRegression(C=1e9, max_iter=1000).fit(logit(p).reshape(-1, 1), y, sample_weight=weights)
    return float(model.coef_[0, 0])


def calibration_intercept(y: np.ndarray, p: np.ndarray, weights: np.ndarray | None = None) -> float:
    """Shift on the logit scale that makes the mean prediction equal the event rate (slope fixed at 1).

    Solved by bracketing, because the equation is monotone in the shift; a shift beyond +-SHIFT_LIMIT (all-or-nothing
    predictions) is reported as the limit.
    """
    offset, y = logit(p), np.asarray(y, dtype=float)
    w = np.ones_like(y) if weights is None else np.asarray(weights, dtype=float)

    def gap(shift: float) -> float:
        return float(np.sum(w * (y - sigmoid(offset + shift))))

    if gap(-SHIFT_LIMIT) < 0:
        return -SHIFT_LIMIT
    if gap(SHIFT_LIMIT) > 0:
        return SHIFT_LIMIT
    return float(brentq(gap, -SHIFT_LIMIT, SHIFT_LIMIT))


def reliability_table(y: np.ndarray, p: np.ndarray, bins: int = RELIABILITY_BINS) -> list[dict]:
    """Equal-frequency bins of predicted risk: predicted mean, observed rate and size of each."""
    y, p = np.asarray(y, dtype=float), np.asarray(p, dtype=float)
    order = np.argsort(p, kind="stable")
    rows = []
    for chunk in np.array_split(order, bins):
        if len(chunk):
            rows.append({"n": int(len(chunk)), "predicted": round(float(p[chunk].mean()), 3), "observed": round(float(y[chunk].mean()), 3)})
    return rows


def weighted_reliability_table(y: np.ndarray, p: np.ndarray, weights: np.ndarray, bins: int = RELIABILITY_BINS) -> list[dict]:
    """Bins of predicted risk holding equal shares of the total weight: weighted predicted mean and observed rate."""
    y, p, w = np.asarray(y, dtype=float), np.asarray(p, dtype=float), np.asarray(weights, dtype=float)
    order = np.argsort(p, kind="stable")
    share = np.cumsum(w[order]) / w.sum()
    labels = np.minimum((share * bins - 1e-12).astype(int), bins - 1)
    rows = []
    for label in range(bins):
        chunk = order[labels == label]
        if len(chunk):
            rows.append({"n": int(len(chunk)), "predicted": round(float(np.average(p[chunk], weights=w[chunk])), 3), "observed": round(float(np.average(y[chunk], weights=w[chunk])), 3)})
    return rows


def max_bin_gap(y: np.ndarray, p: np.ndarray, bins: int = RELIABILITY_BINS) -> float:
    return float(max(abs(row["predicted"] - row["observed"]) for row in reliability_table(y, p, bins)))


def summarise(y: np.ndarray, p: np.ndarray) -> dict:
    """The standard report for one set of predictions. AUC is None when only one class is present."""
    y, p = np.asarray(y), np.asarray(p, dtype=float)
    has_both = len(np.unique(y)) == 2
    return {
        "n": int(len(y)),
        "events": int(y.sum()),
        "auc": round(float(roc_auc_score(y, p)), 4) if has_both else None,
        "brier": round(float(brier_score_loss(y, p)), 4),
        "calibrationSlope": round(calibration_slope(y, p), 3) if has_both else None,
        "calibrationIntercept": round(calibration_intercept(y, p), 3) if has_both else None,
        "maxBinGap": round(max_bin_gap(y, p), 3),
    }


def summarise_weighted(y: np.ndarray, p: np.ndarray, weights: np.ndarray) -> dict:
    """AUC, Brier, calibration slope and intercept, mean prediction and prevalence, all with case weights.

    `n` and `events` are unweighted counts. With survey weights this is the US-population-representative view.
    """
    y, p, w = np.asarray(y), np.asarray(p, dtype=float), np.asarray(weights, dtype=float)
    has_both = len(np.unique(y[w > 0])) == 2
    return {
        "n": int(len(y)),
        "events": int(y.sum()),
        "auc": round(float(roc_auc_score(y, p, sample_weight=w)), 4) if has_both else None,
        "brier": round(float(brier_score_loss(y, p, sample_weight=w)), 4),
        "calibrationSlope": round(calibration_slope(y, p, w), 3) if has_both else None,
        "calibrationIntercept": round(calibration_intercept(y, p, w), 3) if has_both else None,
        "maxBinGap": round(float(max(abs(r["predicted"] - r["observed"]) for r in weighted_reliability_table(y, p, w))), 3),
        "meanPredicted": round(float(np.average(p, weights=w)), 4),
        "prevalence": round(float(np.average(y, weights=w)), 4),
    }


def _scalar_metrics() -> dict[str, Callable[[np.ndarray, np.ndarray], float]]:
    return {
        "auc": roc_auc_score,
        "brier": brier_score_loss,
        "calibrationSlope": calibration_slope,
        "calibrationIntercept": calibration_intercept,
    }


def bootstrap_ci(y: np.ndarray, p: np.ndarray, repeats: int = 300, seed: int = 11, level: float = 0.95) -> dict[str, list[float]]:
    """Percentile bootstrap intervals for AUC, Brier, calibration slope and intercept (resampling patients)."""
    y, p = np.asarray(y), np.asarray(p, dtype=float)
    rng = np.random.default_rng(seed)
    draws: dict[str, list[float]] = {name: [] for name in _scalar_metrics()}
    for _ in range(repeats):
        index = rng.integers(0, len(y), len(y))
        if len(np.unique(y[index])) < 2:
            continue
        for name, metric in _scalar_metrics().items():
            draws[name].append(metric(y[index], p[index]))
    tail = (1 - level) / 2 * 100
    return {name: [round(float(np.percentile(values, tail)), 3), round(float(np.percentile(values, 100 - tail)), 3)] for name, values in draws.items() if values}


def weighted_scalars(y: np.ndarray, p: np.ndarray, weights: np.ndarray) -> dict[str, float] | None:
    """The four interval metrics with case weights; rows with zero weight are dropped. None if a class has no weight."""
    keep = weights > 0
    y, p, w = y[keep], p[keep], weights[keep]
    if len(np.unique(y)) < 2:
        return None
    return {
        "auc": roc_auc_score(y, p, sample_weight=w),
        "brier": brier_score_loss(y, p, sample_weight=w),
        "calibrationSlope": calibration_slope(y, p, w),
        "calibrationIntercept": calibration_intercept(y, p, w),
    }


def replicate_ci(y: np.ndarray, p: np.ndarray, replicate_weights: np.ndarray, base_weights: np.ndarray | None = None, level: float = 0.95) -> dict[str, list[float]]:
    """Percentile intervals from bootstrap replicates given as per-row weight multipliers, shape (repeats, rows).

    Used with `survey.SurveyDesign.replicate_weights` for design-based intervals. `base_weights` (survey weights) make the
    statistic a weighted one; without them it is the unweighted statistic recomputed on each replicate.
    """
    y, p = np.asarray(y), np.asarray(p, dtype=float)
    draws: dict[str, list[float]] = {name: [] for name in _scalar_metrics()}
    for row in replicate_weights:
        values = weighted_scalars(y, p, row if base_weights is None else row * base_weights)
        if values is None:
            continue
        for name, value in values.items():
            draws[name].append(value)
    tail = (1 - level) / 2 * 100
    return {name: [round(float(np.percentile(v, tail)), 3), round(float(np.percentile(v, 100 - tail)), 3)] for name, v in draws.items() if v}


def reportable(y: np.ndarray) -> bool:
    """Metrics are only reported when there are enough events and non-events to say anything."""
    y = np.asarray(y)
    return int(y.sum()) >= MIN_EVENTS_FOR_METRICS and int((1 - y).sum()) >= MIN_EVENTS_FOR_METRICS
