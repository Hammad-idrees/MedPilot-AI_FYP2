"""Real-patient dengue data: learned lab likelihood ratios and a "dengue vs other fever" model.

Dataset: "A Comprehensive Dengue Dataset of Bangladesh" (Dhaka, 1,000 febrile patients tested for dengue, CC BY 4.0;
data/raw/Dengue-Dataset-Bangladesh.csv). Outcome 1 = confirmed dengue, 0 = non-dengue febrile illness.

NS1, IgG and IgM are dropped: the outcome was decided with them (NS1 agrees with it in 99% of patients), so a model given
them would learn the test, not the patient. Two other Bangladeshi dengue datasets were checked and rejected
(see QUALITY_CHECKS): one separates dengue almost perfectly with unrounded lab values, the other shows almost no platelet
difference between groups.
"""
from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import brier_score_loss, roc_auc_score
from sklearn.model_selection import StratifiedKFold, cross_val_predict
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from xgboost import XGBClassifier

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw" / "Dengue-Dataset-Bangladesh.csv"
RANDOM_STATE = 7

# The lab bins used by the application's evidence rules (x10^3/uL), so the learned ratios replace the estimated ones 1:1.
PLATELET_BINS = [(None, 100, "below 100"), (100, 150, "100-149"), (150, None, "150 or more")]
WBC_BINS = [(None, 4.0, "below 4.0"), (4.0, 11.0, "4.0-11.0"), (11.0, None, "above 11.0")]

QUALITY_CHECKS = {
    "Dengue-Dataset-Bangladesh.csv (Dhaka)": "accepted: lab values rounded as on real reports; platelets separate dengue with AUC 0.91, "
    "with realistic overlap (platelets <100k: LR+ about 7)",
    "Dengue_clinical_dataset.csv (Munshiganj)": "rejected: platelets and WBC separate dengue almost perfectly (AUC 0.99), no non-dengue "
    "patient has platelets below 100k, and values are unrounded (e.g. 149134): probably generated, or labelled from the labs",
    "Dengue Fever Hematological Dataset.csv (Jamalpur)": "rejected: platelets barely differ between groups (AUC 0.53), unrounded values and "
    "duplicate rows: probably artificially enlarged",
    "data.csv (Burkina Faso)": "not used for training: 90% malaria and many patients with two diagnoses at once",
}

FEATURES = ["age", "male", "fever_days", "temperature_c", "platelets_k", "wbc_k", "joint_pain", "headache", "retro_orbital_pain",
            "myalgia", "rash"]


def load_dhaka(path: Path = RAW) -> tuple[pd.DataFrame, pd.Series]:
    raw = pd.read_csv(path)
    joint = raw["Joint_Pain"].astype(str).str.strip().str.lower().map({"absent": 0, "moderate": 1, "severe": 2})
    frame = pd.DataFrame({
        "age": raw["Age"].astype(float),
        "male": (raw["Gender"].astype(str).str.lower() == "male").astype(float),
        "fever_days": raw["Fever_Duration"].astype(float),
        "temperature_c": raw["Body_Temperature"].astype(float),
        "platelets_k": raw["Platelet_Count"].astype(float) / 1000,  # per uL -> x10^3/uL, the app's unit
        "wbc_k": raw["WBC_Count"].astype(float) / 1000,
        "joint_pain": joint.astype(float),
        "headache": raw["Headache"].astype(float),
        "retro_orbital_pain": raw["Retro_Orbital_Pain"].astype(float),
        "myalgia": raw["Myalgia"].astype(float),
        "rash": raw["Rash"].astype(float),
    })
    if frame.isna().any().any():
        raise ValueError(f"unexpected values in {path.name}: {frame.columns[frame.isna().any()].tolist()}")
    return frame, raw["Outcome"].astype(int)


def _bin_mask(x: pd.Series, low, high) -> pd.Series:
    mask = pd.Series(True, index=x.index)
    if low is not None:
        mask &= x >= low
    if high is not None:
        mask &= x < high
    return mask


def _ratio(mask: np.ndarray, y: np.ndarray) -> float:
    # P(finding | dengue) / P(finding | other fever), with 0.5 added to every cell so an empty cell gives no infinity
    pos, neg = y == 1, y == 0
    return ((mask & pos).sum() + 0.5) / (pos.sum() + 1) / (((mask & neg).sum() + 0.5) / (neg.sum() + 1))


def likelihood_ratios(x: pd.Series, y: pd.Series, bins: list, draws: int = 2000, seed: int = RANDOM_STATE) -> list[dict]:
    """Dengue likelihood ratio of each bin, with a 95% bootstrap interval (patients resampled with replacement)."""
    rng = np.random.default_rng(seed)
    xv, yv = x.to_numpy(), y.to_numpy()
    out = []
    for low, high, label in bins:
        mask = _bin_mask(x, low, high).to_numpy()
        boot = []
        for _ in range(draws):
            idx = rng.integers(0, len(yv), len(yv))
            boot.append(_ratio(mask[idx], yv[idx]))
        out.append({
            "bin": label, "from": low, "below": high,
            "dengue": int((mask & (yv == 1)).sum()), "other": int((mask & (yv == 0)).sum()),
            "ratio": round(float(_ratio(mask, yv)), 2),
            "ci95": [round(float(np.percentile(boot, 2.5)), 2), round(float(np.percentile(boot, 97.5)), 2)],
        })
    return out


def _models() -> dict:
    return {
        "logistic_regression": make_pipeline(StandardScaler(), LogisticRegression(C=1.0, max_iter=2000)),
        "random_forest": RandomForestClassifier(n_estimators=300, min_samples_leaf=5, random_state=RANDOM_STATE, n_jobs=-1),
        "gradient_boosting": XGBClassifier(n_estimators=200, max_depth=3, learning_rate=0.05, subsample=0.8, eval_metric="logloss",
                                           random_state=RANDOM_STATE, enable_categorical=False, verbosity=0),
    }


def _sens_spec(y: np.ndarray, p: np.ndarray, threshold: float = 0.5) -> dict:
    pred = p >= threshold
    return {"sensitivity": round(float((pred & (y == 1)).sum() / (y == 1).sum()), 4),
            "specificity": round(float((~pred & (y == 0)).sum() / (y == 0).sum()), 4)}


def evaluate_dengue_models(frame: pd.DataFrame, y: pd.Series, repeats: int = 5) -> dict:
    """Dengue vs other fever, from symptoms and routine labs only: repeated 5-fold out-of-fold predictions per model,
    and the same with labs only and symptoms only, to show what each part adds."""
    groups = {
        "symptoms_and_labs": FEATURES,
        "labs_only": ["platelets_k", "wbc_k"],
        "symptoms_only": [f for f in FEATURES if f not in ("platelets_k", "wbc_k")],
    }
    out: dict = {}
    for group, cols in groups.items():
        out[group] = {}
        for name, model in _models().items():
            aucs, briers, oof_all = [], [], []
            for r in range(repeats):
                cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=RANDOM_STATE + r)
                p = cross_val_predict(model, frame[cols], y, cv=cv, method="predict_proba")[:, 1]
                aucs.append(roc_auc_score(y, p))
                briers.append(brier_score_loss(y, p))
                oof_all.append(p)
            mean_p = np.mean(oof_all, axis=0)
            out[group][name] = {"auc": round(float(np.mean(aucs)), 4), "auc_sd": round(float(np.std(aucs)), 4),
                                "brier": round(float(np.mean(briers)), 4), **_sens_spec(y.to_numpy(), mean_p)}
    # what the fitted logistic regression learned (standardised coefficients: bigger = stronger, sign = direction)
    lr = _models()["logistic_regression"].fit(frame[FEATURES], y)
    coef = lr[-1].coef_[0]
    out["logistic_regression_coefficients"] = {f: round(float(c), 3) for f, c in sorted(zip(FEATURES, coef), key=lambda t: -abs(t[1]))}
    return out


def run(path: Path = RAW) -> dict:
    frame, y = load_dhaka(path)
    return {
        "dataset": {"file": path.name, "patients": int(len(y)), "dengue": int(y.sum()), "other_fever": int((y == 0).sum()),
                    "dropped_columns": ["NS1", "IgG", "IgM", "Area", "AreaType", "HouseType", "District"],
                    "licence": "CC BY 4.0", "source": "https://data.mendeley.com/datasets/zdtc3n6xv2"},
        "quality_checks": QUALITY_CHECKS,
        "likelihood_ratios": {
            "PLT": likelihood_ratios(frame["platelets_k"], y, PLATELET_BINS),
            "WBC": likelihood_ratios(frame["wbc_k"], y, WBC_BINS),
        },
        "models": evaluate_dengue_models(frame, y),
    }
