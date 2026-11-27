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


def fit_bootstrap_models(tail, features: np.ndarray, target: np.ndarray, count: int = BOOTSTRAP_MODELS, seed: int = 7, weights: np.ndarray | None = None, design=None) -> list:
    """Refits clones of `tail` on `count` bootstrap resamples. Resamples missing a class are redrawn.

    Without `design` patients are resampled. With a `survey.SurveyDesign` the PSUs are resampled within strata instead, and
    each replicate's PSU counts (Rao-Wu: n - 1 draws per stratum, scaled by n / (n - 1)) become case weights (times `weights`, the survey weights, when given), so clustering
    widens the interval as it should. Without a design but with `weights` the patients are resampled and fitted weighted.
    """
    rng = np.random.default_rng(seed)
    target = np.asarray(target)
    if design is not None:
        models, attempt = [], 0
        base = np.ones(len(target)) if weights is None else np.asarray(weights, dtype=float)
        while len(models) < count:
            case = base * design.psu_multipliers(rng, "rao_wu")[design.psu_of_row]
            attempt += 1
            if attempt > 20 * count:
                raise RuntimeError("could not draw enough bootstrap replicates with both classes")
            if len(np.unique(target[case > 0])) < 2:
                continue
            models.append(clone(tail).fit(features, target, model__sample_weight=case / case.mean()))
        return models
    models = []
    while len(models) < count:
        index = rng.integers(0, len(target), len(target))
        if len(np.unique(target[index])) < 2:
            continue
        if weights is None:
            models.append(clone(tail).fit(features[index], target[index]))
        else:
            models.append(clone(tail).fit(features[index], target[index], model__sample_weight=np.asarray(weights, dtype=float)[index] / np.mean(np.asarray(weights, dtype=float)[index])))
    return models


def interval(probabilities: np.ndarray, point: float, level: float = INTERVAL_LEVEL) -> dict:
    """Percentile interval of the bootstrap predictions, widened if needed so it always contains the point estimate."""
    tail = (1 - level) / 2 * 100
    low = min(float(np.percentile(probabilities, tail)), point)
    high = max(float(np.percentile(probabilities, 100 - tail)), point)
    return {"low": round(low, 4), "high": round(high, 4), "level": level}
