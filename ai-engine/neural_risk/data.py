"""NHANES loading, labels, leakage masks, imputation and the train/validation/test split for the neural risk model."""
from __future__ import annotations

import os
import sys
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import pandas as pd

ENGINE_ROOT = Path(__file__).resolve().parent.parent
if str(ENGINE_ROOT) not in sys.path:
    sys.path.insert(0, str(ENGINE_ROOT))

from risk_engine.nhanes import LABELLERS, load_nhanes  # noqa: E402  (the existing definitions are reused, not copied)

# Sensitivity variants (all off by default; the headline results use none of them).
MISS_IND = os.environ.get("NR_MISS_IND") == "1"  # add a fastingGlucose-missing indicator input
NO_MONOTONE = os.environ.get("NR_NO_MONOTONE") == "1"  # ablation: no monotone constraints
NO_LEAK_CONTROL = os.environ.get("NR_NO_LEAK") == "1"  # ablation: NO leakage exclusions (expected to inflate diabetes/kidney)
SPLIT_SEED = int(os.environ.get("NR_SPLIT_SEED", "0"))  # validation-fold split seed
BRIDGE_CREAT = os.environ.get("NR_BRIDGE_CREAT") == "1"  # NCHS bridging of 2017-18 enzymatic creatinine to the Jaffe scale

HEADS = ("diabetes", "heart", "kidney")
_BASE_FEATURES = (
    "age", "male", "bmi", "systolicBp", "diastolicBp", "totalCholesterol", "hdl", "hba1c",
    "fastingGlucose", "serumGlucose", "creatinine", "urea", "sodium", "potassium", "hemoglobin", "acr",
)
FEATURES = _BASE_FEATURES + (("fastingGlucose_missing",) if MISS_IND else ())
LOG_FEATURES = ("fastingGlucose", "serumGlucose", "creatinine", "urea", "acr")
TRAIN_CYCLES = ("2011-2012", "2013-2014")
TEST_CYCLES = ("2015-2016", "2017-2018")
VALIDATION_FRACTION = 0.2

EXCLUDED = {
    "diabetes": ["hba1c", "fastingGlucose", "serumGlucose"] + (["fastingGlucose_missing"] if MISS_IND else []),
    "heart": [],
    "kidney": ["creatinine", "acr", "urea"],
}
# +1: risk never falls as the variable rises; -1: risk never rises. Anything absent is unconstrained.
MONOTONE = {h: {} for h in ("diabetes", "heart", "kidney")} if NO_MONOTONE else {
    "diabetes": {"age": 1, "bmi": 1},
    "heart": {"age": 1, "systolicBp": 1, "hdl": -1},
    "kidney": {"age": 1, "systolicBp": 1},
}
if NO_LEAK_CONTROL:
    EXCLUDED = {h: [] for h in EXCLUDED}
KIDNEY_LABEL_DEFINITION = (
    "risk_engine.nhanes LABELLERS['kidney'] (reused unchanged): CKD = urine albumin/creatinine ratio >= 30 mg/g OR "
    "eGFR (CKD-EPI 2021, race-free, from creatinine, age, sex) < 60; negative only if both are measured; "
    "out-of-limit values blanked by load_nhanes(). Single measurement, not confirmed at 3 months."
)
LABEL_NOTES = {
    "diabetes": "diabetesDx only (doctor-diagnosed), as specified; differs from the existing cross-check label which also uses HbA1c>=6.5 or fasting glucose>=126",
    "heart": "risk_engine.nhanes LABELLERS['heart']: chd or angina or heartAttack; negative only if all three answered",
    "kidney": KIDNEY_LABEL_DEFINITION,
}


def allowed_mask() -> np.ndarray:
    """[heads, features] 0/1 matrix: which measurements each head may read."""
    mask = np.ones((len(HEADS), len(FEATURES)), dtype=np.float32)
    for k, head in enumerate(HEADS):
        for name in EXCLUDED[head]:
            mask[k, FEATURES.index(name)] = 0.0
    return mask


def sign_matrix() -> np.ndarray:
    """[heads, features]: +1 / -1 for constrained pairs, 0 for unconstrained."""
    sign = np.zeros((len(HEADS), len(FEATURES)), dtype=np.float32)
    for k, head in enumerate(HEADS):
        for name, direction in MONOTONE[head].items():
            sign[k, FEATURES.index(name)] = direction
    return sign


@dataclass(frozen=True)
class Split:
    x: np.ndarray  # [n, features], imputed and standardised
    y: np.ndarray  # [n, heads], NaN where the label is missing
    w: np.ndarray  # survey weight (WTMEC2YR/4)
    asian: np.ndarray
    cluster: np.ndarray  # integer id of (cycle, stratum, psu)
    stratum: np.ndarray  # integer id of (cycle, stratum)
    cycle: np.ndarray
    raw: pd.DataFrame | None = None  # untransformed rows (for the cross-check baselines that carry their own preprocessing)


def build_labels(frame: pd.DataFrame) -> np.ndarray:
    diabetes = np.where(frame["diabetesDx"].isna(), np.nan, (frame["diabetesDx"] == 1).astype(float))
    heart = LABELLERS["heart"](frame).to_numpy(dtype=float)
    kidney = LABELLERS["kidney"](frame).to_numpy(dtype=float)
    return np.column_stack([diabetes, heart, kidney])


def _transform(frame: pd.DataFrame, medians: pd.Series) -> np.ndarray:
    values = frame[list(FEATURES)].astype(float).fillna(medians)
    for name in LOG_FEATURES:
        values[name] = np.log1p(values[name].clip(lower=0))
    return values.to_numpy()


def load_splits(seed: int | None = None) -> tuple[dict[str, Split], dict]:
    seed = SPLIT_SEED if seed is None else seed
    frame = load_nhanes().reset_index(drop=True)
    if BRIDGE_CREAT:  # NCHS: DxC (Jaffe) = 1.051 x Cobas (enzymatic) - 0.06945 mg/dL, applied to 2017-2018 only
        late = frame["cycle"] == "2017-2018"
        frame.loc[late, "creatinine"] = 1.051 * frame.loc[late, "creatinine"] - 0.06945
    if MISS_IND:
        frame["fastingGlucose_missing"] = frame["fastingGlucose"].isna().astype(float)
    labels = build_labels(frame)
    cluster_key = frame["cycle"].astype(str) + "|" + frame["stratum"].astype(str) + "|" + frame["psu"].astype(str)
    stratum_key = frame["cycle"].astype(str) + "|" + frame["stratum"].astype(str)
    cluster_id = pd.factorize(cluster_key)[0]
    stratum_id = pd.factorize(stratum_key)[0]

    is_train_period = frame["cycle"].isin(TRAIN_CYCLES).to_numpy()
    is_test = frame["cycle"].isin(TEST_CYCLES).to_numpy()
    rng = np.random.default_rng(seed)
    train_clusters = np.unique(cluster_id[is_train_period])
    val_clusters = set(rng.choice(train_clusters, size=int(round(VALIDATION_FRACTION * len(train_clusters))), replace=False))
    in_val = np.array([c in val_clusters for c in cluster_id]) & is_train_period
    is_train = is_train_period & ~in_val

    medians = frame.loc[is_train, list(FEATURES)].median()
    raw = _transform(frame, medians)
    log_frame = pd.DataFrame(raw, columns=FEATURES)
    mean, std = log_frame[is_train].mean(), log_frame[is_train].std().replace(0, 1.0)
    x = ((log_frame - mean) / std).to_numpy(dtype=np.float32)

    def take(idx: np.ndarray) -> Split:
        return Split(
            x=x[idx], y=labels[idx].astype(np.float32), w=frame["weight"].to_numpy(dtype=np.float64)[idx],
            asian=frame["asian"].to_numpy()[idx], cluster=cluster_id[idx], stratum=stratum_id[idx],
            cycle=frame["cycle"].to_numpy()[idx], raw=frame.iloc[np.flatnonzero(idx)].reset_index(drop=True),
        )

    splits = {"train": take(is_train), "val": take(in_val), "test": take(is_test)}
    info = {
        "n_train": int(is_train.sum()), "n_val": int(in_val.sum()), "n_test": int(is_test.sum()),
        "imputation": "median of the training split (per measurement), applied to train/val/test; no missingness indicators; "
                      "then log1p for glucose/creatinine/urea/ACR and z-scoring with training mean/sd",
        "scaler": {"medians": {n: float(medians[n]) for n in FEATURES}, "mean": {n: float(mean[n]) for n in FEATURES},
                   "std": {n: float(std[n]) for n in FEATURES}},
        "missing_rate_train": {n: float(frame.loc[is_train, n].isna().mean()) for n in FEATURES},
    }
    return splits, info
