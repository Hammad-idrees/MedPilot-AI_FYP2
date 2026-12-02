"""Handling of measurements that were not supplied.

Point estimate: a missing input is filled with a regression estimate from the inputs that were supplied
(scikit-learn's IterativeImputer). The imputer is the first step of each model pipeline, so in cross-validation it is
refitted on every training fold and never sees the rows it is scored on. No missing-indicator columns are used: in
some training sets (the kidney data) missingness itself tracks the diagnosis, and an indicator would let the model
learn that artefact.

Range: the point estimate hides how much the missing values could matter, so `donor_range` also rescores the
patient with real values taken from the most similar training patients and reports the spread.
"""
from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.experimental import enable_iterative_imputer  # noqa: F401  (activates IterativeImputer)
from sklearn.impute import IterativeImputer
from sklearn.linear_model import BayesianRidge

from .schema import FEATURES

DONORS = 30
MIN_DONORS = 10
RANGE_LEVEL = 0.8
BINARY_FEATURES = {"male", "exerciseAngina"}


def _bounds(features: list[str]) -> tuple[list[float], list[float]]:
    low = [0.0 if name in BINARY_FEATURES else float(FEATURES[name]["min"]) for name in features]
    high = [1.0 if name in BINARY_FEATURES else float(FEATURES[name]["max"]) for name in features]
    return low, high


def make_imputer(features: list[str], random_state: int = 7) -> IterativeImputer:
    """Regression imputer that keeps every estimate inside the API's clinical limits."""
    low, high = _bounds(features)
    return IterativeImputer(
        estimator=BayesianRidge(),
        max_iter=15,
        tol=1e-2,
        initial_strategy="median",
        min_value=low,
        max_value=high,
        random_state=random_state,
    )


def donor_range(
    score_rows,
    training: pd.DataFrame,
    row: pd.DataFrame,
    level: float = RANGE_LEVEL,
    donors: int = DONORS,
):
    """Score range over completions taken from similar training patients, or None when too few donors exist.

    `score_rows` maps a DataFrame of completed rows to probabilities. Similarity uses only the supplied inputs,
    each scaled by its spread in the training data.
    """
    supplied = [name for name in row.columns if pd.notna(row.iloc[0][name])]
    missing = [name for name in row.columns if name not in supplied]
    if not missing or not supplied:
        return None
    pool = training.dropna(subset=missing)
    pool = pool.dropna(subset=supplied) if len(pool.dropna(subset=supplied)) >= MIN_DONORS else pool
    if len(pool) < MIN_DONORS:
        return None
    spread = training[supplied].std().replace(0, 1.0).fillna(1.0)
    distance = (((pool[supplied] - row.iloc[0][supplied]) / spread) ** 2).sum(axis=1, min_count=1).fillna(np.inf)
    nearest = pool.loc[distance.sort_values(kind="stable").index[:donors]]
    completions = pd.DataFrame([row.iloc[0]] * len(nearest), columns=row.columns).reset_index(drop=True)
    for name in missing:
        completions[name] = nearest[name].to_numpy()
    probabilities = np.asarray(score_rows(completions), dtype=float)
    tail = (1 - level) / 2 * 100
    return {
        "low": round(float(np.percentile(probabilities, tail)), 4),
        "high": round(float(np.percentile(probabilities, 100 - tail)), 4),
        "level": level,
        "donors": int(len(nearest)),
    }
