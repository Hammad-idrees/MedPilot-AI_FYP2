"""Probability calibration fitted on out-of-fold predictions.

Only two methods are offered: none, and a sigmoid (Platt) map on the logit scale with two parameters. Isotonic
regression needs far more data than these datasets have (a few hundred patients), so it is not offered for them.
The calibrator is cross-fitted: when its effect is measured, each fold's predictions are calibrated by a map fitted
on the other folds' predictions, so the measured improvement is not an in-sample artefact.
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import brier_score_loss
from sklearn.model_selection import StratifiedKFold

from .metrics import logit, sigmoid

MIN_BRIER_GAIN = 5e-4  # a calibrator that gains less than this is not worth its two extra parameters


@dataclass(frozen=True)
class Calibrator:
    """p -> sigmoid(slope * logit(p) + intercept). `method` is "none" for the identity map."""

    method: str = "none"
    slope: float = 1.0
    intercept: float = 0.0

    def apply(self, p) -> np.ndarray:
        values = np.asarray(p, dtype=float)
        return values if self.method == "none" else sigmoid(self.slope * logit(values) + self.intercept)

    def describe(self) -> dict:
        return {"method": self.method, "slope": round(self.slope, 4), "intercept": round(self.intercept, 4)}


def fit_sigmoid(p: np.ndarray, y: np.ndarray) -> Calibrator:
    model = LogisticRegression(C=1e9, max_iter=1000).fit(logit(p).reshape(-1, 1), y)
    return Calibrator("sigmoid", float(model.coef_[0, 0]), float(model.intercept_[0]))


def cross_fitted(p: np.ndarray, y: np.ndarray, method: str = "sigmoid", folds: int = 5, seed: int = 7) -> np.ndarray:
    """Out-of-fold calibrated probabilities: each fold is mapped by a calibrator fitted on the remaining folds."""
    p, y = np.asarray(p, dtype=float), np.asarray(y)
    if method == "none":
        return p.copy()
    result = np.empty_like(p)
    for train, test in StratifiedKFold(n_splits=folds, shuffle=True, random_state=seed).split(p, y):
        result[test] = fit_sigmoid(p[train], y[train]).apply(p[test])
    return result


def choose_calibrator(p: np.ndarray, y: np.ndarray) -> tuple[Calibrator, dict]:
    """Picks "none" or "sigmoid" by cross-fitted Brier score, then fits the chosen map on all predictions.

    Returns the calibrator and the comparison that justified the choice.
    """
    before = float(brier_score_loss(y, p))
    after = float(brier_score_loss(y, cross_fitted(p, y)))
    use_sigmoid = after < before - MIN_BRIER_GAIN
    chosen = fit_sigmoid(p, y) if use_sigmoid else Calibrator()
    return chosen, {"brierUncalibrated": round(before, 4), "brierCrossFittedSigmoid": round(after, 4), "chosen": chosen.method}
