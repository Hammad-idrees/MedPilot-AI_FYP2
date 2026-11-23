"""Bootstrap uncertainty for a predicted probability.

The downstream part of a pipeline (everything after imputation) is refitted on resampled training patients. The spread
of those models' predictions for one patient shows how much the estimate depends on which patients happened to be in
the training data. It covers MODEL uncertainty only: it says nothing about whether the patient resembles the training
population, about measurement error, or about the label itself, and it is not a guarantee of coverage.
Conformal prediction is deliberately not used: with a few hundred training patients its coverage guarantee is weak.
"""
from __future__ import annotations

import numpy as np
from sklearn.base import clone

INTERVAL_LEVEL = 0.8
BOOTSTRAP_MODELS = 60


def fit_bootstrap_models(tail, features: np.ndarray, target: np.ndarray, count: int = BOOTSTRAP_MODELS, seed: int = 7) -> list:
    """Refits clones of `tail` on `count` bootstrap resamples. Resamples missing a class are redrawn."""
    rng = np.random.default_rng(seed)
    target = np.asarray(target)
    models = []
    while len(models) < count:
        index = rng.integers(0, len(target), len(target))
        if len(np.unique(target[index])) < 2:
            continue
        models.append(clone(tail).fit(features[index], target[index]))
    return models


def interval(probabilities: np.ndarray, point: float, level: float = INTERVAL_LEVEL) -> dict:
    """Percentile interval of the bootstrap predictions, widened if needed so it always contains the point estimate."""
    tail = (1 - level) / 2 * 100
    low = min(float(np.percentile(probabilities, tail)), point)
    high = max(float(np.percentile(probabilities, 100 - tail)), point)
    return {"low": round(low, 4), "high": round(high, 4), "level": level}
