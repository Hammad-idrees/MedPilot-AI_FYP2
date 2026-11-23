"""Candidate model pipelines, and the checks that decide whether a fitted candidate is clinically sensible."""
from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import SplineTransformer, StandardScaler
from xgboost import XGBClassifier

from .imputation import BINARY_FEATURES, make_imputer
from .transformers import LogColumns

RANDOM_STATE = 7
SIMPLICITY_ORDER = ["logistic_regression", "spline_logistic", "gradient_boosting"]
SPLINE_KNOTS, SPLINE_DEGREE = 4, 2
MONOTONE_TOLERANCE = 0.002  # a probability may dip by this much along a grid before the model counts as non-monotone
XGB_DEFAULTS = {"n_estimators": 150, "max_depth": 2, "learning_rate": 0.05}


def _imputer(spec: dict, kind: str):
    if kind == "median":
        return SimpleImputer(strategy="median")  # what the first release used; kept to measure the change
    return make_imputer(spec["features"], RANDOM_STATE)


def _directions(spec: dict) -> tuple[int, ...]:
    up, down = set(spec.get("monotone_increasing", [])), set(spec.get("monotone_decreasing", []))
    return tuple(1 if name in up else -1 if name in down else 0 for name in spec["features"])


def _logistic(spec: dict, imputer: str) -> Pipeline:
    log_indices = tuple(spec["features"].index(name) for name in spec.get("log_features", []))
    return Pipeline(
        [("impute", _imputer(spec, imputer)), ("log", LogColumns(indices=log_indices)), ("scale", StandardScaler()), ("model", LogisticRegression(C=1.0, max_iter=2000))]
    )


def _spline_logistic(spec: dict, imputer: str) -> Pipeline:
    names = spec["features"]
    smooth = [i for i, name in enumerate(names) if name not in BINARY_FEATURES]
    binary = [i for i, name in enumerate(names) if name in BINARY_FEATURES]
    basis = SplineTransformer(n_knots=SPLINE_KNOTS, degree=SPLINE_DEGREE, knots="quantile", include_bias=False, extrapolation="constant")
    return Pipeline(
        [
            ("impute", _imputer(spec, imputer)),
            ("expand", ColumnTransformer([("spline", basis, smooth), ("binary", "passthrough", binary)])),
            ("scale", StandardScaler()),
            ("model", LogisticRegression(C=0.3, max_iter=3000)),
        ]
    )


def _boosted(spec: dict, imputer: str) -> Pipeline:
    params = {**XGB_DEFAULTS, **spec.get("xgb_params", {})}
    model = XGBClassifier(
        **params,
        subsample=0.8,
        reg_lambda=2.0,
        eval_metric="logloss",
        random_state=RANDOM_STATE,
        monotone_constraints=_directions(spec),
        enable_categorical=False,  # every input is numeric; newer xgboost defaults this to True
        verbosity=0,
    )
    return Pipeline([("impute", _imputer(spec, imputer)), ("model", model)])


BUILDERS = {"logistic_regression": _logistic, "spline_logistic": _spline_logistic, "gradient_boosting": _boosted}


def build_candidates(spec: dict, imputer: str = "iterative") -> dict[str, Pipeline]:
    return {name: BUILDERS[name](spec, imputer) for name in SIMPLICITY_ORDER}


def build_candidate(spec: dict, name: str, imputer: str = "iterative") -> Pipeline:
    return BUILDERS[name](spec, imputer)


def violates_monotone(fitted: Pipeline, spec: dict, training: pd.DataFrame) -> list[str]:
    """Features along which a fitted model moves the wrong way for a clinically obvious direction.

    Other inputs sit at their training median; the feature runs over its 2nd to 98th percentile. The boosted model
    is constrained when it is fitted, so it is not checked here.
    """
    problems = []
    base = training.median()
    for name, direction in zip(spec["features"], _directions(spec)):
        if direction == 0:
            continue
        low, high = training[name].quantile([0.02, 0.98])
        grid = np.linspace(low, high, 25)
        rows = pd.DataFrame([base] * len(grid), columns=spec["features"]).reset_index(drop=True)
        rows[name] = grid
        steps = np.diff(fitted.predict_proba(rows)[:, 1]) * direction
        if steps.min() < -MONOTONE_TOLERANCE:
            problems.append(name)
    return problems
