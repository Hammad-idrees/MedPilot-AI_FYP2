"""Feature schema shared by training and inference.

The API speaks in clinical units ("canonical" features). Each model uses a subset, plus a few
derived flags, so the same definitions decide what training sees and what a request may contain.
"""
from __future__ import annotations

import math

# Canonical request features: label, unit and hard limits. Values outside the limits are rejected;
# they are data-entry errors, not patients.
FEATURES: dict[str, dict] = {
    "age": {"label": "Age", "unit": "years", "min": 18, "max": 110},
    "sex": {"label": "Sex", "unit": "", "choices": ["MALE", "FEMALE"]},
    "bmi": {"label": "BMI", "unit": "kg/m2", "min": 10, "max": 80},
    "systolicBp": {"label": "Systolic BP", "unit": "mmHg", "min": 60, "max": 260},
    "diastolicBp": {"label": "Diastolic BP", "unit": "mmHg", "min": 30, "max": 160},
    "glucose": {"label": "Glucose", "unit": "mg/dL", "min": 30, "max": 800},
    "totalCholesterol": {"label": "Total cholesterol", "unit": "mg/dL", "min": 60, "max": 700},
    "creatinine": {"label": "Creatinine", "unit": "mg/dL", "min": 0.2, "max": 20},
    "urea": {"label": "Blood urea", "unit": "mg/dL", "min": 1, "max": 400},
    "sodium": {"label": "Sodium", "unit": "mmol/L", "min": 100, "max": 180},
    "potassium": {"label": "Potassium", "unit": "mmol/L", "min": 1.5, "max": 9},
    "hemoglobin": {"label": "Haemoglobin", "unit": "g/dL", "min": 3, "max": 22},
    "exerciseAngina": {"label": "Exercise-induced angina", "unit": "", "choices": [0, 1]},
}

# Labels for features that only exist inside a model (derived from request features).
DERIVED_LABELS = {
    "male": "Male sex",
}

# What each model is trained on. `features` is the exact column order the model sees.
# `required` features must be present for a prediction; `min_present` bounds how much may be imputed.
MODEL_SPECS: dict[str, dict] = {
    "diabetes": {
        "label": "Type 2 diabetes",
        "dataset": "diabetes.csv",
        "dataset_label": "Pima Indians Diabetes (NIDDK)",
        "features": ["glucose", "diastolicBp", "bmi", "age"],
        # More glucose, BMI, age or blood pressure never lowers the score. This is clinically sound and
        # stops the explanation from saying that a higher blood pressure lowers diabetes risk.
        "monotone_increasing": ["glucose", "diastolicBp", "bmi", "age"],
        "required": ["glucose"],
        "min_present": 3,
        # The model only ever saw women aged 21 or older.
        "applicability": [
            {"feature": "male", "equals": 1.0, "note": "This model was trained only on women, so the score for a man is less reliable."},
            {"feature": "age", "below": 21, "note": "This model was trained on people aged 21 and over."},
        ],
        "caveat": (
            "Trained on Pima Indian women aged 21+, where glucose was measured two hours into an oral glucose "
            "tolerance test. Fasting or random glucose is only an approximation."
        ),
    },
    "heart": {
        "label": "Heart disease",
        "dataset": "heart.csv",
        "dataset_label": "Heart disease, statlog (UCI)",
        "features": ["age", "male", "systolicBp", "totalCholesterol", "exerciseAngina"],
        "required": ["age", "male"],
        "min_present": 4,
        "excluded_features": {
            "chestPainType": (
                "In this referral population patients with NO chest pain had the highest rate of disease, so the model "
                "would have told a doctor that an absent symptom raises risk. Removing it cost about 0.05 AUC."
            ),
            "fastingBloodSugar": "Its coefficient was slightly negative and adding it did not improve accuracy.",
        },
        "caveat": (
            "Trained on 270 patients referred for cardiac evaluation, so it is tuned to a higher-risk population "
            "than a general clinic sees, and it cannot see chest pain, ECG or stress-test findings. A low score does "
            "not exclude coronary disease. Angina on exertion comes from the clinical history."
        ),
    },
    "kidney": {
        "label": "Chronic kidney disease",
        "dataset": "kidney.csv",
        "dataset_label": "Chronic kidney disease (UCI)",
        "features": ["age", "diastolicBp", "glucose", "urea", "creatinine", "sodium", "potassium", "hemoglobin"],
        "required": ["creatinine"],
        # Age is always known, so it must not count towards the minimum on its own.
        "count_features": ["diastolicBp", "glucose", "urea", "creatinine", "sodium", "potassium", "hemoglobin"],
        "excluded_features": {
            "hypertension": (
                "Every patient WITHOUT kidney disease in this dataset had no hypertension and no diabetes (a selection "
                "artifact), so the model read either flag as near-proof of disease and scored hypertensive or diabetic "
                "patients above 99%. Removing both cost about 0.003 AUC."
            ),
            "diabetes": "Removed for the same reason as hypertension.",
        },
        "min_present": 4,
        "log_features": ["glucose", "urea", "creatinine"],
        "caveat": (
            "Trained on 400 patients from one hospital in India; urine test results were left out because MedPilot "
            "does not record them. Sodium, potassium and haemoglobin were missing far more often in patients with "
            "kidney disease than in others, which the model cannot use, so the cross-validated accuracy is optimistic "
            "for real clinics and scores are less reliable when those labs are missing."
        ),
    },
}


# Cross-check models trained on NHANES (US adults). They never replace the condition's main model: their estimate is
# shown beside it, labelled as a population model of PREVALENT disease. `nhanes_label` names the label definition in
# risk_engine/nhanes.py. Predictors exclude every input that defines the label (leakage), see nhanes.LEAKY_FOR.
CROSSCHECK_SPECS: dict[str, dict] = {
    "diabetes_nhanes": {
        "condition": "diabetes",
        "label": "Diabetes (US population model, no glucose)",
        "dataset_label": "NHANES 2011-2018 adults (CDC)",
        "nhanes_label": "diabetes",
        "features": ["age", "male", "bmi", "systolicBp", "diastolicBp", "totalCholesterol"],
        "monotone_increasing": ["age", "bmi"],
        "required": ["age"],
        "count_features": ["bmi", "systolicBp", "diastolicBp", "totalCholesterol"],
        "min_present": 2,
        "caveat": (
            "Estimates how likely a US adult with these body measurements and blood pressure is to have diabetes (diagnosed "
            "or found by HbA1c or fasting glucose). It does not use glucose, so it is a screening cross-check and not a "
            "replacement for a glucose or HbA1c result. Trained on a US survey with prevalent, not incident, disease."
        ),
    },
    "heart_nhanes": {
        "condition": "heart",
        "label": "Heart disease (US population model, self-reported)",
        "dataset_label": "NHANES 2011-2018 adults (CDC)",
        "nhanes_label": "heart",
        "features": ["age", "male", "bmi", "systolicBp", "totalCholesterol"],
        "monotone_increasing": ["age", "male"],
        "required": ["age"],
        "count_features": ["bmi", "systolicBp", "totalCholesterol"],
        "min_present": 2,
        "caveat": (
            "Estimates how likely a US adult with these values is to report coronary heart disease, angina or a heart "
            "attack. The label is self-reported and describes disease that already exists; people treated for it often have "
            "lower cholesterol and blood pressure than before, which weakens those two inputs. Hypertension diagnosis and "
            "treatment are not used."
        ),
    },
    "kidney_nhanes": {
        "condition": "kidney",
        "label": "Chronic kidney disease (US population model, no creatinine)",
        "dataset_label": "NHANES 2011-2018 adults (CDC)",
        "nhanes_label": "kidney",
        "features": ["age", "male", "bmi", "systolicBp", "diastolicBp", "glucose", "hemoglobin"],
        "monotone_increasing": ["age"],
        "monotone_decreasing": ["hemoglobin"],
        "required": ["age"],
        "count_features": ["bmi", "systolicBp", "diastolicBp", "glucose", "hemoglobin"],
        "min_present": 3,
        "caveat": (
            "Estimates how likely a US adult with these values is to have albuminuria or a reduced eGFR on a single "
            "measurement. Creatinine, urea and urine albumin are not used, because they define the label, so this is a "
            "screening cross-check and not a replacement for kidney function tests. The label's eGFR uses serum creatinine "
            "measured with the Jaffe method in 2011-2016 and an enzymatic method in 2017-18 (not bridged)."
        ),
    },
}


def feature_label(name: str) -> str:
    return FEATURES.get(name, {}).get("label") or DERIVED_LABELS.get(name, name)


def validate_features(raw: dict) -> tuple[dict, list[str], list[str]]:
    """Returns (clean values, problems, ignored keys). Missing values (None) are simply dropped."""
    clean: dict = {}
    problems: list[str] = []
    ignored = [key for key in raw if key not in FEATURES]

    for name, spec in FEATURES.items():
        value = raw.get(name)
        if value is None or value == "":
            continue
        if "choices" in spec:
            if value not in spec["choices"]:
                problems.append(f"{spec['label']} must be one of {spec['choices']}")
                continue
            clean[name] = value
            continue
        try:
            is_number = not isinstance(value, bool) and isinstance(value, (int, float)) and math.isfinite(value)
        except OverflowError:  # integers too large to be a float, e.g. 10**400
            is_number = False
        if not is_number:
            problems.append(f"{spec['label']} must be a number")
            continue
        if not spec["min"] <= value <= spec["max"]:
            problems.append(f"{spec['label']} must be between {spec['min']} and {spec['max']} {spec['unit']}".strip())
            continue
        clean[name] = float(value)

    return clean, problems, ignored


def to_model_features(clean: dict) -> dict:
    """Adds the derived model inputs (binary sex) to validated request features."""
    model_inputs = dict(clean)
    if "sex" in clean:
        model_inputs["male"] = 1.0 if clean["sex"] == "MALE" else 0.0
    return model_inputs
