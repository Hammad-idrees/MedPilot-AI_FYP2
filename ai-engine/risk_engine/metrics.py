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


def calibration_slope(y: np.ndarray, p: np.ndarray) -> float:
    model = LogisticRegression(C=1e9, max_iter=1000).fit(logit(p).reshape(-1, 1), y)
    return float(model.coef_[0, 0])


def calibration_intercept(y: np.ndarray, p: np.ndarray) -> float:
    """Shift on the logit scale that makes the mean prediction equal the event rate (slope fixed at 1).

    Solved by bracketing, because the equation is monotone in the shift; a shift beyond +-SHIFT_LIMIT (all-or-nothing
    predictions) is reported as the limit.
    """
    offset, y = logit(p), np.asarray(y, dtype=float)

    def gap(shift: float) -> float:
        return float(np.sum(y - sigmoid(offset + shift)))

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


def reportable(y: np.ndarray) -> bool:
    """Metrics are only reported when there are enough events and non-events to say anything."""
    y = np.asarray(y)
    return int(y.sum()) >= MIN_EVENTS_FOR_METRICS and int((1 - y).sum()) >= MIN_EVENTS_FOR_METRICS
