"""Loads the public development datasets and cleans them to the shared feature schema."""
from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd

from .nhanes import labelled, load_nhanes
from .schema import CROSSCHECK_SPECS, FEATURES, MODEL_SPECS

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "data" / "raw"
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


def load_crosscheck(key: str, frame: pd.DataFrame | None = None) -> tuple[pd.DataFrame, pd.Series, pd.DataFrame]:
    """NHANES predictors, label and the full labelled table (for subgroup columns such as `asian`)."""
    spec = CROSSCHECK_SPECS[key]
    table, target = labelled(spec["nhanes_label"], load_nhanes() if frame is None else frame)
    return table[spec["features"]], target, table
