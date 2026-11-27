"""Trains one model per condition (plus NHANES cross-check models) and writes the artifacts and model cards."""
from __future__ import annotations

import json
from datetime import date
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.metrics import brier_score_loss, roc_auc_score

from .candidates import RANDOM_STATE, build_candidate
from .datasets import MIN_ADULT_AGE, RAW_DIR, load_condition, load_crosscheck  # noqa: F401  (re-exported for callers and tests)
from .evaluation import compare_candidates, nested_auc, oof_predictions, reliability_report
from .metrics import summarise
from .nhanes import CREATININE_ASSAY_NOTE, FASTING_NOTE, LABEL_DEFINITIONS, LEAKY_FOR, NHANES_CITATION, NHANES_LICENCE, SURVEY_NOTE
from .schema import CROSSCHECK_SPECS, MODEL_SPECS
from .survey import SurveyDesign
from .uncertainty import BOOTSTRAP_MODELS, INTERVAL_LEVEL, fit_bootstrap_models
from .weighted import compare_fits, fit_weighted

ROOT = Path(__file__).resolve().parent.parent
MODEL_DIR = ROOT / "models"
BACKGROUND_ROWS = 100
TRAINING_ROWS_KEPT = 2000  # donor pool for the missing-input range
SMALL_DATA_REPEATS = 3
LARGE_DATA_REPEATS = 1

MEANING = (
    "The label in the training data is 'has the condition now'. The score is how closely a patient's "
    "measurements resemble patients with the condition; it is not a forecast over a time horizon. "
    "Driver bars compare each value with a typical patient without the condition. "
    "The headline accuracy is a nested cross-validation estimate, in which the model is chosen without "
    "seeing the data it is scored on."
)
MEANING_LARGE = MEANING.replace(
    "The headline accuracy is a nested cross-validation estimate, in which the model is chosen without seeing the data it is scored on.",
    "The headline accuracy is a 5-fold cross-validation estimate on the training survey; it describes US adults, not any other population.",
)
IMPUTATION_NOTE = (
    "A measurement that was not supplied is estimated from the ones that were (iterative regression imputation, fitted "
    "inside each cross-validation fold). The patient is also rescored with real values from the most similar training "
    "patients, and that spread is returned as the range if values are estimated."
)
UNCERTAINTY_NOTE = (
    f"The interval is the {int(INTERVAL_LEVEL * 100)}% spread of {BOOTSTRAP_MODELS} models refitted on bootstrap resamples of the "
    "training patients. It reflects model uncertainty only, not whether the patient resembles the training population, "
    "measurement error or label error, and it is not a coverage guarantee."
)
UNCERTAINTY_NOTE_SURVEY = (
    f"The interval is the {int(INTERVAL_LEVEL * 100)}% spread of {BOOTSTRAP_MODELS} models refitted on bootstrap resamples in which the survey's "
    "primary sampling units are resampled within strata (so clustering widens it). It reflects model uncertainty only, not whether the "
    "patient resembles the training population, measurement error or label error, and it is not a coverage guarantee."
)


def _reference_values(features: pd.DataFrame, target: pd.Series) -> dict[str, float]:
    """A typical patient WITHOUT the condition: the median of each measurement, and the share for yes/no inputs.

    Using the median for a yes/no input would always pick the majority value, so that value could never
    appear as a risk factor (for heart disease the median non-patient is male, hiding male sex entirely).
    """
    negatives = features[target == 0]
    reference = {}
    for name in features.columns:
        column = negatives[name].dropna()
        is_binary = features[name].dropna().isin([0, 1]).all()
        value = column.mean() if is_binary else column.median()
        reference[name] = float(value) if pd.notna(value) else float(features[name].median())
    return reference


def _previous_release(spec: dict, model_name: str, features: pd.DataFrame, target: pd.Series, repeats: int) -> dict:
    """The same model family as first released (median imputation, no calibration), scored with today's metrics."""
    previous = oof_predictions(build_candidate(spec, model_name, "median"), features, target, repeats).mean(axis=0)
    return {"imputation": "median", "calibration": "none", **summarise(target.to_numpy(), previous)}


def _weighting_statement(weighting: dict) -> str:
    """One sentence for the model card saying how the model was fitted and what its probabilities mean."""
    prevalence = weighting["weighted"]["prevalenceWeighted"]
    if weighting["decision"]["choice"] == "weighted":
        return (
            f"Fitted with NHANES survey weights, so its probabilities refer to US adults (survey-weighted prevalence {prevalence:.1%}), not to the "
            "sampled adults. Weighted fitting matched the weighted prevalence better than an unweighted fit without losing discrimination."
        )
    return (
        "Fitted without survey weights, so its probabilities refer to the sampled adults, who are not a US population sample "
        f"(the survey-weighted prevalence is {prevalence:.1%}). A weighted fit was compared and not adopted."
    )


def fit_artifact(key: str, spec: dict, features: pd.DataFrame, target: pd.Series, *, large: bool, provenance: dict, previous: bool, survey: dict | None = None) -> dict:
    """Selects a model, estimates accuracy and calibration honestly, refits on all data and returns the artifact.

    `survey` ({"weights": ..., "design": SurveyDesign}) is given for the NHANES cross-check models. The model family is
    selected unweighted; weighted and unweighted fits of it are then compared (risk_engine/weighted.py) and the fit that the
    pre-set rule picks is the one deployed. The bootstrap interval resamples PSUs within strata when a design is given.
    """
    repeats = LARGE_DATA_REPEATS if large else SMALL_DATA_REPEATS
    best, comparison = compare_candidates(spec, features, target, repeats)
    if large:  # thousands of rows: the comparison itself is a stable estimate and a nested loop would take minutes
        accuracy, accuracy_std = comparison[best]["auc"], comparison[best]["auc_std"]
        method = "5-fold cross-validation (model chosen on the same folds; selection among 3 candidates on thousands of rows)"
    else:
        accuracy, accuracy_std = nested_auc(spec, features, target)
        method = "nested cross-validation (model chosen without seeing the data it is scored on)"

    weighting, fit_weights = None, None
    if survey is not None:
        weighting = compare_fits(spec, best, features, target, survey["weights"], survey["design"])
        weighting["statement"] = _weighting_statement(weighting)
        if weighting["decision"]["choice"] == "weighted":
            fit_weights = survey["weights"]
            accuracy, accuracy_std = weighting["weighted"]["aucUnweighted"], 0.0
            method += "; fitted with survey weights (AUROC on the unweighted sample, see `weighting` for the weighted basis)"

    pipeline = build_candidate(spec, best)
    calibrator, reliability = reliability_report(pipeline, features, target, repeats, fit_weights)
    out_of_fold = reliability.pop("oof")
    pipeline = pipeline.fit(features, target) if fit_weights is None else fit_weighted(pipeline, features, target, fit_weights)

    imputed = pipeline[0].transform(features)
    bootstrap = fit_bootstrap_models(pipeline[1:], imputed, target.to_numpy(), seed=RANDOM_STATE, weights=fit_weights, design=None if survey is None else survey["design"])
    negatives = features[target == 0]
    background = pipeline[:-1].transform(negatives)
    background = background[np.random.RandomState(RANDOM_STATE).permutation(len(background))[:BACKGROUND_ROWS]]
    kept = features.sample(min(len(features), TRAINING_ROWS_KEPT), random_state=RANDOM_STATE).reset_index(drop=True)

    card = {
        "condition": spec.get("condition", key),
        "label": spec["label"],
        "dataset": spec.get("dataset_label", ""),
        "rows": int(len(features)),
        "positives": int(target.sum()),
        "features": spec["features"],
        "selected_model": best,
        "cross_validation": comparison,
        "nested_auc": round(float(accuracy), 4),
        "nested_auc_std": None if large else round(float(accuracy_std), 4),  # one cross-validation run on thousands of rows: no spread to report
        "accuracy_method": method,
        "out_of_fold_auc": round(float(roc_auc_score(target, out_of_fold)), 4),
        "out_of_fold_brier": round(float(brier_score_loss(target, out_of_fold)), 4),
        "calibration": reliability["bins"],
        "reliability": reliability,
        "previousRelease": _previous_release(spec, best, features, target, repeats) if previous else None,
        "caveat": spec["caveat"] if weighting is None else f"{spec['caveat']} {weighting['statement']}",
        "weighting": weighting,
        "weightedPrevalence": None if weighting is None else weighting["weighted"]["prevalenceWeighted"],
        "excluded_features": spec.get("excluded_features", {}),
        "provenance": provenance,
        "imputation": IMPUTATION_NOTE,
        "uncertainty": UNCERTAINTY_NOTE if survey is None else UNCERTAINTY_NOTE_SURVEY,
        "trained_on": date.today().isoformat(),
        "meaning": MEANING_LARGE if large else MEANING,
    }
    return {
        "condition": spec.get("condition", key),
        "key": key,
        "pipeline": pipeline,
        "calibrator": calibrator,
        "bootstrap_models": bootstrap,
        "training_rows": kept,
        "reference": _reference_values(features, target),
        "background": background,
        "model_type": best,
        "features": spec["features"],
        "medians": {name: float(features[name].median()) for name in spec["features"]},
        "ranges": {name: [float(features[name].quantile(0.01)), float(features[name].quantile(0.99))] for name in spec["features"]},
        "base_rate": float(target.mean()),
        "card": card,
    }


def train_condition(condition: str) -> dict:
    features, target = load_condition(condition)
    spec = MODEL_SPECS[condition]
    provenance = {"source": spec["dataset_label"], "rows": int(len(features)), "design": "development data only; no survey weights"}
    return fit_artifact(condition, spec, features, target, large=False, provenance=provenance, previous=True)


def train_crosscheck(key: str) -> dict:
    spec = CROSSCHECK_SPECS[key]
    features, target, table = load_crosscheck(key)
    provenance = {
        "source": "CDC / NCHS NHANES 2011-2018 public-use data, adults 18+ who attended the examination",
        "licence": NHANES_LICENCE,
        "citation": NHANES_CITATION,
        "label": LABEL_DEFINITIONS[spec["nhanes_label"]],
        "predictorsExcludedAsLeaky": LEAKY_FOR[spec["nhanes_label"]],
        "rows": int(len(features)),
        "nonHispanicAsianRows": int(table["asian"].sum()),
        "design": "US population (survey weights and design variables carried in the table); prevalent disease, not incident disease; no Pakistani data",
        "survey": SURVEY_NOTE,
        "dataNotes": [FASTING_NOTE, CREATININE_ASSAY_NOTE] if spec["nhanes_label"] != "heart" else [],
    }
    survey = {"weights": table["weight"].to_numpy(dtype=float), "design": SurveyDesign.from_frame(table)}
    artifact = fit_artifact(key, spec, features, target, large=True, provenance=provenance, previous=False, survey=survey)
    artifact["card"]["provenance"]["fit"] = artifact["card"]["weighting"]["decision"]["choice"]
    return artifact


def train_all(model_dir: Path = MODEL_DIR, validate: bool = True) -> dict[str, dict]:
    """Trains every model, optionally runs the external validation, and writes artifacts plus model_cards.json."""
    model_dir.mkdir(parents=True, exist_ok=True)
    artifacts = {condition: train_condition(condition) for condition in MODEL_SPECS}
    artifacts.update({key: train_crosscheck(key) for key in CROSSCHECK_SPECS})
    if validate:
        from .validation import attach_validation  # imported here to keep the training module free of validation code

        attach_validation(artifacts)
    for key, artifact in artifacts.items():
        joblib.dump(artifact, model_dir / f"{key}.joblib")
    cards = {condition: dict(artifacts[condition]["card"]) for condition in MODEL_SPECS}
    for key, spec in CROSSCHECK_SPECS.items():
        cards[spec["condition"]]["crossCheck"] = artifacts[key]["card"]
    (model_dir / "model_cards.json").write_text(json.dumps(cards, indent=2), encoding="utf-8")
    return cards
