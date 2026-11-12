"""Loads the public datasets, cleans them to the shared schema, and trains one model per condition."""
from __future__ import annotations

import json
from datetime import date
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import brier_score_loss, roc_auc_score
from sklearn.model_selection import RepeatedStratifiedKFold, StratifiedKFold, cross_val_predict, cross_validate
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from xgboost import XGBClassifier

from .schema import FEATURES, MODEL_SPECS
from .transformers import LogColumns

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "data" / "raw"
MODEL_DIR = ROOT / "models"
RANDOM_STATE = 7
BACKGROUND_ROWS = 100
MIN_ADULT_AGE = FEATURES["age"]["min"]


def _within_limits(series: pd.Series, name: str) -> pd.Series:
    """Values outside the API limits are data-entry errors in these datasets; treat them as missing."""
    spec = FEATURES[name]
    return series.where(series.between(spec["min"], spec["max"]))


def _letters(series: pd.Series) -> pd.Series:
    """Lower-case letters only. The raw files carry stray tabs, spaces and quote marks in some labels."""
    return series.astype("string").str.lower().str.replace(r"[^a-z]", "", regex=True)


def _load_diabetes() -> tuple[pd.DataFrame, pd.Series]:
    raw = pd.read_csv(RAW_DIR / "diabetes.csv")
    # Zero is used for "not measured" in these three columns.
    frame = pd.DataFrame(
        {
            "glucose": raw["plas"].replace(0, np.nan),
            "diastolicBp": raw["pres"].replace(0, np.nan),
            "bmi": raw["mass"].replace(0, np.nan),
            "age": raw["age"].astype(float),
        }
    )
    for name in ["glucose", "diastolicBp", "bmi"]:
        frame[name] = _within_limits(frame[name], name)
    return frame, (raw["class"] == "tested_positive").astype(int)


def _load_heart() -> tuple[pd.DataFrame, pd.Series]:
    raw = pd.read_csv(RAW_DIR / "heart.csv")
    frame = pd.DataFrame(
        {
            "age": raw["age"].astype(float),
            "male": raw["sex"].astype(float),
            "systolicBp": raw["resting_blood_pressure"].astype(float),
            "totalCholesterol": raw["serum_cholestoral"].astype(float),
            "exerciseAngina": raw["exercise_induced_angina"].astype(float),
        }
    )
    return frame, (raw["class"] == "present").astype(int)


def _load_kidney() -> tuple[pd.DataFrame, pd.Series]:
    raw = pd.read_csv(RAW_DIR / "kidney.csv")
    label = _letters(raw["classification"])
    frame = pd.DataFrame(
        {
            "age": raw["age"],
            "diastolicBp": raw["bp"],
            "glucose": raw["bgr"],
            "urea": raw["bu"],
            "creatinine": raw["sc"],
            "sodium": raw["sod"],
            "potassium": raw["pot"],
            "hemoglobin": raw["hemo"],
        }
    ).astype(float)
    for name in ["glucose", "urea", "creatinine", "sodium", "potassium", "hemoglobin", "diastolicBp"]:
        frame[name] = _within_limits(frame[name], name)
    return frame, label.str.startswith("ckd").astype(int)  # "notckd" does not start with "ckd"


LOADERS = {"diabetes": _load_diabetes, "heart": _load_heart, "kidney": _load_kidney}


def load_condition(condition: str) -> tuple[pd.DataFrame, pd.Series]:
    frame, target = LOADERS[condition]()
    adults = frame["age"].isna() | (frame["age"] >= MIN_ADULT_AGE)  # the tool is for adults only
    frame, target = frame[adults].reset_index(drop=True), target[adults].reset_index(drop=True)
    return frame[MODEL_SPECS[condition]["features"]], target


def _candidates(condition: str) -> dict[str, Pipeline]:
    spec = MODEL_SPECS[condition]
    log_indices = tuple(spec["features"].index(name) for name in spec.get("log_features", []))
    increasing = set(spec.get("monotone_increasing", []))
    monotone = tuple(1 if name in increasing else 0 for name in spec["features"])
    return {
        "logistic_regression": Pipeline(
            [
                ("impute", SimpleImputer(strategy="median")),
                ("log", LogColumns(indices=log_indices)),
                ("scale", StandardScaler()),
                ("model", LogisticRegression(C=1.0, max_iter=2000)),
            ]
        ),
        "gradient_boosting": Pipeline(
            [
                ("impute", SimpleImputer(strategy="median")),
                (
                    "model",
                    XGBClassifier(
                        n_estimators=150,
                        max_depth=2,
                        learning_rate=0.05,
                        subsample=0.8,
                        reg_lambda=2.0,
                        eval_metric="logloss",
                        random_state=RANDOM_STATE,
                        monotone_constraints=monotone,
                        enable_categorical=False,  # every input is numeric; newer xgboost defaults this to True
                        verbosity=0,
                    ),
                ),
            ]
        ),
    }


def _calibration_bins(y: pd.Series, probability: np.ndarray, bins: int = 5) -> list[dict]:
    edges = np.linspace(0, 1, bins + 1)
    rows = []
    for low, high in zip(edges[:-1], edges[1:]):
        mask = (probability >= low) & ((probability < high) if high < 1 else (probability <= high))
        if mask.sum():
            rows.append({"range": [round(low, 2), round(high, 2)], "n": int(mask.sum()), "predicted": round(float(probability[mask].mean()), 3), "observed": round(float(y[mask].mean()), 3)})
    return rows


def _select_model(condition: str, features: pd.DataFrame, target: pd.Series, repeats: int) -> tuple[str, dict]:
    """Compares the candidates by repeated cross-validation and picks one. A simpler model wins ties."""
    cv = RepeatedStratifiedKFold(n_splits=5, n_repeats=repeats, random_state=RANDOM_STATE)
    comparison = {}
    for name, pipeline in _candidates(condition).items():
        scores = cross_validate(pipeline, features, target, cv=cv, scoring={"auc": "roc_auc", "brier": "neg_brier_score"})
        comparison[name] = {
            "auc": round(float(scores["test_auc"].mean()), 4),
            "auc_std": round(float(scores["test_auc"].std()), 4),
            "brier": round(float(-scores["test_brier"].mean()), 4),
        }
    boosted_clearly_better = comparison["gradient_boosting"]["auc"] > comparison["logistic_regression"]["auc"] + 0.01
    return ("gradient_boosting" if boosted_clearly_better else "logistic_regression"), comparison


def _nested_auc(condition: str, features: pd.DataFrame, target: pd.Series) -> tuple[float, float]:
    """Honest accuracy estimate: the model is chosen using only each outer training fold, never its test fold.

    Reporting the score that was used to choose the model would be optimistic.
    """
    outer = RepeatedStratifiedKFold(n_splits=5, n_repeats=2, random_state=RANDOM_STATE)
    aucs = []
    for train_index, test_index in outer.split(features, target):
        x_train, y_train = features.iloc[train_index], target.iloc[train_index]
        chosen, _ = _select_model(condition, x_train, y_train, repeats=1)
        model = _candidates(condition)[chosen].fit(x_train, y_train)
        aucs.append(roc_auc_score(target.iloc[test_index], model.predict_proba(features.iloc[test_index])[:, 1]))
    return float(np.mean(aucs)), float(np.std(aucs))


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


def train_condition(condition: str) -> dict:
    """Selects a model, estimates its accuracy honestly, refits on all data and returns the artifact."""
    features, target = load_condition(condition)
    best, comparison = _select_model(condition, features, target, repeats=3)
    nested_mean, nested_std = _nested_auc(condition, features, target)
    pipeline = _candidates(condition)[best]

    out_of_fold = cross_val_predict(pipeline, features, target, cv=StratifiedKFold(n_splits=5, shuffle=True, random_state=RANDOM_STATE), method="predict_proba")[:, 1]
    pipeline.fit(features, target)

    reference = _reference_values(features, target)
    negatives = features[target == 0]
    background = pipeline[:-1].transform(negatives)
    background = background[np.random.RandomState(RANDOM_STATE).permutation(len(background))[:BACKGROUND_ROWS]]

    spec = MODEL_SPECS[condition]
    return {
        "condition": condition,
        "pipeline": pipeline,
        "reference": reference,
        "background": background,
        "model_type": best,
        "features": spec["features"],
        "medians": {name: float(features[name].median()) for name in spec["features"]},
        "ranges": {name: [float(features[name].quantile(0.01)), float(features[name].quantile(0.99))] for name in spec["features"]},
        "base_rate": float(target.mean()),
        "card": {
            "condition": condition,
            "label": spec["label"],
            "dataset": spec["dataset_label"],
            "rows": int(len(features)),
            "positives": int(target.sum()),
            "features": spec["features"],
            "selected_model": best,
            "cross_validation": comparison,
            "nested_auc": round(nested_mean, 4),
            "nested_auc_std": round(nested_std, 4),
            "out_of_fold_auc": round(float(roc_auc_score(target, out_of_fold)), 4),
            "out_of_fold_brier": round(float(brier_score_loss(target, out_of_fold)), 4),
            "calibration": _calibration_bins(target, out_of_fold),
            "caveat": spec["caveat"],
            "excluded_features": spec.get("excluded_features", {}),
            "trained_on": date.today().isoformat(),
            "meaning": (
                "The label in the training data is 'has the condition now'. The score is how closely a patient's "
                "measurements resemble patients with the condition; it is not a forecast over a time horizon. "
                "Driver bars compare each value with a typical patient without the condition. "
                "The headline accuracy is a nested cross-validation estimate, in which the model is chosen without "
                "seeing the data it is scored on."
            ),
        },
    }


def train_all(model_dir: Path = MODEL_DIR) -> dict[str, dict]:
    model_dir.mkdir(parents=True, exist_ok=True)
    cards = {}
    for condition in MODEL_SPECS:
        artifact = train_condition(condition)
        joblib.dump(artifact, model_dir / f"{condition}.joblib")
        cards[condition] = artifact["card"]
    (model_dir / "model_cards.json").write_text(json.dumps(cards, indent=2), encoding="utf-8")
    return cards
