"""Model comparison and honest accuracy estimates by repeated and nested cross-validation."""
from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.base import clone
from sklearn.metrics import brier_score_loss, roc_auc_score
from sklearn.model_selection import RepeatedStratifiedKFold, StratifiedKFold, cross_val_predict

from .calibration import Calibrator, choose_calibrator, cross_fitted
from .candidates import RANDOM_STATE, SIMPLICITY_ORDER, build_candidate, build_candidates, violates_monotone
from .metrics import reliability_table, summarise, summarise_weighted
from .weighted import oof_predictions as weighted_oof_predictions

AUC_MARGIN = 0.01  # a more complex candidate must beat the simpler one by this much to be chosen


def oof_predictions(pipeline, features: pd.DataFrame, target: pd.Series, repeats: int, folds: int = 5) -> np.ndarray:
    """Out-of-fold probabilities, shape (repeats, rows). Every preprocessing step is refitted inside each fold."""
    runs = [
        cross_val_predict(clone(pipeline), features, target, cv=StratifiedKFold(folds, shuffle=True, random_state=RANDOM_STATE + r), method="predict_proba")[:, 1]
        for r in range(repeats)
    ]
    return np.vstack(runs)


def compare_candidates(spec: dict, features: pd.DataFrame, target: pd.Series, repeats: int, imputer: str = "iterative") -> tuple[str, dict]:
    """Scores every candidate and picks one. A simpler model wins unless a later one is clearly better.

    A candidate that is not monotone along a clinically obvious direction is reported but cannot be chosen.
    """
    y = target.to_numpy()
    comparison = {}
    for name, pipeline in build_candidates(spec, imputer).items():
        runs = oof_predictions(pipeline, features, target, repeats)
        aucs = [roc_auc_score(y, run) for run in runs]
        problems = [] if name == "gradient_boosting" else violates_monotone(clone(pipeline).fit(features, target), spec, features)
        comparison[name] = {
            "auc": round(float(np.mean(aucs)), 4),
            "auc_std": round(float(np.std(aucs)), 4),
            "brier": round(float(np.mean([brier_score_loss(y, run) for run in runs])), 4),
            "notMonotoneIn": problems,
        }
    eligible = [name for name in SIMPLICITY_ORDER if not comparison[name]["notMonotoneIn"]] or ["gradient_boosting"]
    best = eligible[0]
    for name in eligible[1:]:
        if comparison[name]["auc"] > comparison[best]["auc"] + AUC_MARGIN:
            best = name
    return best, comparison


def nested_auc(spec: dict, features: pd.DataFrame, target: pd.Series) -> tuple[float, float]:
    """Accuracy estimate in which the model is chosen using only each outer training fold, never its test fold."""
    outer = RepeatedStratifiedKFold(n_splits=5, n_repeats=2, random_state=RANDOM_STATE)
    aucs = []
    for train_index, test_index in outer.split(features, target):
        x_train, y_train = features.iloc[train_index], target.iloc[train_index]
        chosen, _ = compare_candidates(spec, x_train, y_train, repeats=1)
        model = build_candidate(spec, chosen).fit(x_train, y_train)
        aucs.append(roc_auc_score(target.iloc[test_index], model.predict_proba(features.iloc[test_index])[:, 1]))
    return float(np.mean(aucs)), float(np.std(aucs))


def reliability_report(pipeline, features: pd.DataFrame, target: pd.Series, repeats: int, weights: np.ndarray | None = None) -> tuple[Calibrator, dict]:
    """Calibration before and after the cross-fitted calibrator, from the average of repeated out-of-fold predictions.

    With survey `weights` the models are fitted weighted, the calibrator is chosen and fitted on a weighted basis, and the
    result also carries `weighted` before/after summaries (the US-representative view). The plain `before` and `after`
    are always the unweighted-sample view, so the two bases can be compared.
    """
    y = target.to_numpy()
    if weights is None:
        mean_oof = oof_predictions(pipeline, features, target, repeats).mean(axis=0)
    else:
        mean_oof = np.vstack([weighted_oof_predictions(pipeline, features, target, weights, seed=RANDOM_STATE + r) for r in range(repeats)]).mean(axis=0)
    calibrator, choice = choose_calibrator(mean_oof, y, weights)
    calibrated = cross_fitted(mean_oof, y, calibrator.method, weights=weights) if calibrator.method != "none" else mean_oof
    report = {
        "before": summarise(y, mean_oof),
        "after": summarise(y, calibrated),
        "bins": reliability_table(y, calibrated),
        "calibrator": {**calibrator.describe(), **choice},
        "oof": mean_oof,
    }
    if weights is not None:
        report["weighted"] = {"before": summarise_weighted(y, mean_oof, weights), "after": summarise_weighted(y, calibrated, weights)}
    return calibrator, report
