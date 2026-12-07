"""Refittable baselines for the full run: XGBoost, logistic regression and the existing risk_engine cross-check families.

All are fitted on the same training rows, the same leakage masks and the same survey weights as the neural model, so they can be
refitted under Rao-Wu training multipliers. The cross-check baseline is the *family* of the deployed NHANES cross-check models
(`risk_engine.schema.CROSSCHECK_SPECS`: features, model type, own imputer/transformer) refitted on 2011-2014 only; the deployed
joblib models were fitted on 2011-2018 and would have seen the test years.
"""
from __future__ import annotations

import warnings

import numpy as np
import pandas as pd
import xgboost as xgb
from sklearn.linear_model import LogisticRegression

from risk_engine.candidates import build_candidate
from risk_engine.schema import CROSSCHECK_SPECS
from risk_engine.weighted import fit_weighted

from .data import HEADS, Split, allowed_mask

CROSSCHECK_KEY = {"diabetes": "diabetes_nhanes", "heart": "heart_nhanes", "kidney": "kidney_nhanes"}
CROSSCHECK_TYPE = {"diabetes_nhanes": "gradient_boosting", "heart_nhanes": "logistic_regression", "kidney_nhanes": "gradient_boosting"}


def _cols(k: int) -> np.ndarray:
    return np.flatnonzero(allowed_mask()[k] > 0)


def fit_xgb_logit(train: Split, val: Split, test: Split, w_train: np.ndarray | None = None, n_jobs: int = 4) -> dict[str, dict[str, dict[str, np.ndarray]]]:
    """Per head: XGBoost (early stopping on the validation fold) and logistic (C=1). Returns {model: {head: {val, test}}}."""
    w_train = train.w if w_train is None else w_train
    out: dict = {"xgboost": {}, "logistic": {}}
    for k, head in enumerate(HEADS):
        cols = _cols(k)
        keep, vkeep = ~np.isnan(train.y[:, k]) & (w_train > 0), ~np.isnan(val.y[:, k])
        x, y, w = train.x[keep][:, cols], train.y[keep, k], w_train[keep] / w_train[keep].mean()
        boost = xgb.XGBClassifier(n_estimators=400, max_depth=3, learning_rate=0.05, subsample=0.8, colsample_bytree=0.8,
                                  eval_metric="logloss", early_stopping_rounds=30, n_jobs=n_jobs, random_state=0)
        boost.fit(x, y, sample_weight=w, eval_set=[(val.x[vkeep][:, cols], val.y[vkeep, k])],
                  sample_weight_eval_set=[val.w[vkeep] / val.w[vkeep].mean()], verbose=False)
        logit = LogisticRegression(C=1.0, max_iter=2000).fit(x, y, sample_weight=w)
        out["xgboost"][head] = {"val": boost.predict_proba(val.x[:, cols])[:, 1], "test": boost.predict_proba(test.x[:, cols])[:, 1]}
        out["logistic"][head] = {"val": logit.predict_proba(val.x[:, cols])[:, 1], "test": logit.predict_proba(test.x[:, cols])[:, 1]}
    return out


def fit_crosscheck(train: Split, val: Split, test: Split, w_train: np.ndarray | None = None) -> dict[str, dict[str, np.ndarray]]:
    """Cross-check family per head (own features/imputer/model type), labelled with the neural head's label, weighted."""
    w_train = train.w if w_train is None else w_train
    out: dict = {}
    for k, head in enumerate(HEADS):
        key = CROSSCHECK_KEY[head]
        spec = CROSSCHECK_SPECS[key]
        keep = ~np.isnan(train.y[:, k]) & (w_train > 0)
        pipe = build_candidate(spec, CROSSCHECK_TYPE[key])
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            fitted = fit_weighted(pipe, train.raw.loc[keep, spec["features"]], pd.Series(train.y[keep, k].astype(int)), w_train[keep])
            out[head] = {"val": fitted.predict_proba(val.raw[spec["features"]])[:, 1], "test": fitted.predict_proba(test.raw[spec["features"]])[:, 1]}
    return out
