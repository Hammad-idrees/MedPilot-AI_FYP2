"""Fitting the NHANES cross-check models with survey weights, and the evidence for choosing between weighted and unweighted.

The weights (examination weights, pooled over four cycles) make the sample represent US adults: NHANES oversamples older
adults, Black, Hispanic and Asian participants. An unweighted fit therefore learns the SAMPLE's prevalence. A weighted fit
learns US prevalence but gives some participants a lot more influence, which can add noise.

The comparison uses the same model family, the same folds and out-of-fold predictions for both fits, and scores both on a
weighted basis (US-representative) and an unweighted basis. Imputation (IterativeImputer) is NOT weighted in either fit.

Decision rule, fixed before the comparison was run: adopt the weighted fit for a model only if
  1. its mean predicted probability is closer to the weighted prevalence than the unweighted fit's, AND
  2. its weighted calibration intercept is closer to 0, AND
  3. discrimination does not worsen materially: weighted AUROC and unweighted AUROC each fall by at most 0.01.
Otherwise the model stays unweighted.
"""
from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.base import clone
from sklearn.metrics import roc_auc_score
from sklearn.model_selection import StratifiedKFold

from .candidates import RANDOM_STATE, build_candidate
from .metrics import summarise_weighted
from .survey import SurveyDesign

MATERIAL_AUC_LOSS = 0.01
COMPARISON_REPEATS = 200


def normalised_weights(weights: pd.Series | np.ndarray) -> np.ndarray:
    """Weights rescaled to mean 1, so regularisation behaves as with unweighted rows. Their ratios are untouched."""
    values = np.asarray(weights, dtype=float)
    if not np.all(np.isfinite(values)) or np.any(values <= 0):
        raise ValueError("survey weights must be finite and positive")
    return values / values.mean()


def fit_weighted(pipeline, features: pd.DataFrame, target: pd.Series, weights: np.ndarray):
    """A clone of `pipeline` fitted with case weights passed to its final model (the imputer ignores them)."""
    return clone(pipeline).fit(features, target, model__sample_weight=normalised_weights(weights))


def oof_predictions(pipeline, features: pd.DataFrame, target: pd.Series, weights: np.ndarray | None, folds: int = 5, seed: int = RANDOM_STATE) -> np.ndarray:
    """Out-of-fold probabilities; each fold's model is fitted on the other folds (weighted when `weights` is given)."""
    out = np.empty(len(target))
    splitter = StratifiedKFold(folds, shuffle=True, random_state=seed)
    for train, test in splitter.split(features, target):
        if weights is None:
            model = clone(pipeline).fit(features.iloc[train], target.iloc[train])
        else:
            model = fit_weighted(pipeline, features.iloc[train], target.iloc[train], weights[train])
        out[test] = model.predict_proba(features.iloc[test])[:, 1]
    return out


def _row(y: np.ndarray, p: np.ndarray, w: np.ndarray) -> dict:
    weighted = summarise_weighted(y, p, w)
    return {
        "aucWeighted": weighted["auc"],
        "aucUnweighted": round(float(roc_auc_score(y, p)), 4),
        "brierWeighted": weighted["brier"],
        "calibrationSlopeWeighted": weighted["calibrationSlope"],
        "calibrationInterceptWeighted": weighted["calibrationIntercept"],
        "meanPredictedWeighted": weighted["meanPredicted"],
        "prevalenceWeighted": weighted["prevalence"],
        "meanPredictedUnweighted": round(float(p.mean()), 4),
        "prevalenceUnweighted": round(float(y.mean()), 4),
    }


def decide(unweighted: dict, weighted: dict) -> dict:
    """Applies the decision rule above to two rows from `_row`."""
    closer_mean = abs(weighted["meanPredictedWeighted"] - weighted["prevalenceWeighted"]) < abs(unweighted["meanPredictedWeighted"] - unweighted["prevalenceWeighted"])
    closer_intercept = abs(weighted["calibrationInterceptWeighted"]) < abs(unweighted["calibrationInterceptWeighted"])
    auc_w_loss = unweighted["aucWeighted"] - weighted["aucWeighted"]
    auc_u_loss = unweighted["aucUnweighted"] - weighted["aucUnweighted"]
    keeps_discrimination = auc_w_loss <= MATERIAL_AUC_LOSS and auc_u_loss <= MATERIAL_AUC_LOSS
    adopt = closer_mean and closer_intercept and keeps_discrimination
    reasons = [
        "mean predicted is closer to the weighted prevalence" if closer_mean else "mean predicted is not closer to the weighted prevalence",
        "weighted calibration intercept is closer to 0" if closer_intercept else "weighted calibration intercept is not closer to 0",
        f"discrimination {'holds' if keeps_discrimination else 'falls materially'} (weighted AUROC change {-auc_w_loss:+.3f}, unweighted {-auc_u_loss:+.3f}; limit -{MATERIAL_AUC_LOSS})",
    ]
    return {"choice": "weighted" if adopt else "unweighted", "reasons": reasons}


def compare_fits(spec: dict, model_type: str, features: pd.DataFrame, target: pd.Series, weights: np.ndarray, design: SurveyDesign | None = None, repeats: int = COMPARISON_REPEATS) -> dict:
    """Unweighted vs weighted fit of one model family: out-of-fold scores on both bases and the decision.

    With `design`, also a design-based interval for the change in weighted AUROC (weighted fit minus unweighted fit).
    """
    pipeline = build_candidate(spec, model_type)
    y = target.to_numpy()
    w = np.asarray(weights, dtype=float)
    p_unweighted = oof_predictions(pipeline, features, target, None)
    p_weighted = oof_predictions(pipeline, features, target, w)
    rows = {"unweighted": _row(y, p_unweighted, w), "weighted": _row(y, p_weighted, w)}
    result = {"modelType": model_type, "rows": int(len(y)), "events": int(y.sum()), **rows, "decision": decide(rows["unweighted"], rows["weighted"])}
    if design is not None:
        gaps = []
        for replicate in design.replicate_weights(repeats, seed=17, method="rao_wu"):
            rw = w * replicate
            if (rw > 0).sum() and len(np.unique(y[rw > 0])) == 2:
                keep = rw > 0
                gaps.append(roc_auc_score(y[keep], p_weighted[keep], sample_weight=rw[keep]) - roc_auc_score(y[keep], p_unweighted[keep], sample_weight=rw[keep]))
        point = rows["weighted"]["aucWeighted"] - rows["unweighted"]["aucWeighted"]
        result["aucWeightedChange"] = {"difference": round(float(point), 4), "ci95": [round(float(np.percentile(gaps, 2.5)), 4), round(float(np.percentile(gaps, 97.5)), 4)]}
    return result
