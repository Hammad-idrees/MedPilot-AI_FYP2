"""NHANES (US CDC survey) adults: the independent source used to train cross-check models and to validate others.

The label of each condition is built from measurements that are NOT allowed to be predictors of that label (see
`LABEL_DEFINITIONS`). The labels describe PREVALENT disease in a US population; they are not incident-disease outcomes.

`fastingGlucose` in the committed table is already blank for everyone outside the fasting subsample (see
training/fetch_nhanes.py), so the diabetes label only ever sees a fasting-qualified glucose. The `glucose` input
(`serumGlucose`, biochemistry profile) is fasting or not and is a predictor only for models whose label does not use glucose.
The table also holds the survey design (`weight` = WTMEC2YR / 4, `fastingWeight` = WTSAF2YR / 4, `stratum`, `psu`; see
risk_engine/survey.py): used for weighted prevalence, design-based intervals and the weighted-fit comparison (risk_engine/weighted.py).
"""
from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd

from .schema import FEATURES

NHANES_FILE = Path(__file__).resolve().parent.parent / "data" / "nhanes" / "nhanes_adults.csv"
HBA1C_DIABETES = 6.5  # percent, ADA diagnostic threshold
FASTING_GLUCOSE_DIABETES = 126  # mg/dL
ACR_ALBUMINURIA = 30  # mg/g
EGFR_CKD = 60  # mL/min/1.73 m2

NHANES_LICENCE = (
    "NHANES public-use data, CDC/NCHS, used under the NCHS Data User Agreement (statistical reporting and analysis only; "
    "no attempt to identify any person; no linking to identifiable data)."
)
NHANES_CITATION = (
    "Centers for Disease Control and Prevention (CDC). National Center for Health Statistics (NCHS). National Health and "
    "Nutrition Examination Survey Data. Hyattsville, MD: U.S. Department of Health and Human Services, Centers for Disease "
    "Control and Prevention, 2011-2018."
)
SURVEY_NOTE = (
    "Point estimates in the external-validation tables are unweighted: they describe the sampled adults, not US adults (for "
    "example the diabetes label is 18.1% unweighted against about 13.6% survey-weighted, and non-Hispanic Asian adults are "
    "12.9% of the sample against about 5.5% of the weighted population). A survey-weighted summary is given beside them. "
    "Confidence intervals on NHANES data are design-based: primary sampling units are resampled within strata with the Rao-Wu "
    "correction (n - 1 draws per stratum). They are not always wider than a bootstrap of individual people: clustering widens "
    "intervals for prevalence-like quantities (Brier score, calibration intercept) but barely affects rank-based AUROC. The plain "
    "with-replacement resampling of units is shown for comparison; with only 2 or 3 units per stratum it is noisy and biased narrow."
)
CREATININE_ASSAY_NOTE = (
    "Serum creatinine changed assay: 2011-12 to 2015-16 are Jaffe (IDMS-standardised, Beckman DxC800) and 2017-18 is "
    "enzymatic (Roche Cobas 6000). The NCHS bridging equation (DxC = 1.051 x Cobas - 0.06945 mg/dL) was not applied; it "
    "would change 15 kidney labels and 21 eGFR < 60 labels among the 5,533 adults of 2017-18 and move the pooled eGFR < 60 "
    "share from 7.75% to 7.65%. The kidney label and the eGFR in it therefore mix two assays."
)
FASTING_NOTE = (
    "Fasting glucose is counted only for participants in the fasting subsample (WTSAF2YR > 0: fasted 8 to under 24 hours "
    "with a lab result); a glucose from a non-fasting participant is ignored for the label."
)

LABEL_DEFINITIONS = {
    "diabetes": "Diabetes: told by a doctor, or HbA1c of 6.5% or more, or fasting glucose of 126 mg/dL or more (fasting subsample only, WTSAF2YR > 0).",
    "heart": "Heart disease: self-reported coronary heart disease, angina or heart attack (asked of ages 20 and over).",
    "kidney": "Chronic kidney disease: urine albumin/creatinine ratio of 30 mg/g or more, or eGFR (CKD-EPI 2021) below 60. A single measurement, not confirmed after 3 months.",
}
# Inputs that define each label and so can never be predictors of it.
LEAKY_FOR = {
    "diabetes": ["glucose", "hba1c", "fastingGlucose"],
    "heart": [],
    "kidney": ["creatinine", "acr", "urea"],
}


def egfr_ckd_epi_2021(creatinine: pd.Series, age: pd.Series, male: pd.Series) -> pd.Series:
    """CKD-EPI 2021 creatinine equation (race-free), mL/min/1.73 m2."""
    kappa = np.where(male == 1, 0.9, 0.7)
    alpha = np.where(male == 1, -0.302, -0.241)
    ratio = creatinine / kappa
    value = 142 * np.minimum(ratio, 1) ** alpha * np.maximum(ratio, 1) ** -1.200 * 0.9938**age
    return pd.Series(np.where(male == 1, value, value * 1.012), index=creatinine.index)


def _within_limits(frame: pd.DataFrame) -> pd.DataFrame:
    """Values outside the API's clinical limits are treated as missing, exactly as for the other training sets."""
    result = frame.copy()
    for name, spec in FEATURES.items():
        if name in result and "min" in spec:
            result[name] = result[name].where(result[name].between(spec["min"], spec["max"]))
    return result


def _diabetes_label(frame: pd.DataFrame) -> pd.Series:
    positive = (frame["diabetesDx"] == 1) | (frame["hba1c"] >= HBA1C_DIABETES) | (frame["fastingGlucose"] >= FASTING_GLUCOSE_DIABETES)
    tested = frame["hba1c"].notna() | frame["fastingGlucose"].notna()
    known_negative = (frame["diabetesDx"] == 0) & tested & ~positive
    return pd.Series(np.where(positive, 1.0, np.where(known_negative, 0.0, np.nan)), index=frame.index)


def _heart_label(frame: pd.DataFrame) -> pd.Series:
    answers = frame[["chd", "angina", "heartAttack"]]
    positive = (answers == 1).any(axis=1)
    all_answered = answers.notna().all(axis=1)
    return pd.Series(np.where(positive, 1.0, np.where(all_answered, 0.0, np.nan)), index=frame.index)


def _kidney_label(frame: pd.DataFrame) -> pd.Series:
    egfr = egfr_ckd_epi_2021(frame["creatinine"], frame["age"], frame["male"])
    low_egfr, albuminuria = egfr < EGFR_CKD, frame["acr"] >= ACR_ALBUMINURIA
    positive = low_egfr | albuminuria
    measured = egfr.notna() & frame["acr"].notna()
    return pd.Series(np.where(positive, 1.0, np.where(measured, 0.0, np.nan)), index=frame.index)


def _diabetes_a1c_label(frame: pd.DataFrame) -> pd.Series:
    """Diagnosis or HbA1c only: independent of glucose, so a glucose-based model can be checked without circularity."""
    positive = (frame["diabetesDx"] == 1) | (frame["hba1c"] >= HBA1C_DIABETES)
    negative = (frame["diabetesDx"] == 0) & (frame["hba1c"] < HBA1C_DIABETES)
    return pd.Series(np.where(positive, 1.0, np.where(negative, 0.0, np.nan)), index=frame.index)


def _albuminuria_label(frame: pd.DataFrame) -> pd.Series:
    """Albuminuria only: independent of serum creatinine, so a creatinine-based model can be checked without circularity."""
    return pd.Series(np.where(frame["acr"].isna(), np.nan, (frame["acr"] >= ACR_ALBUMINURIA).astype(float)), index=frame.index)


def _low_egfr_label(frame: pd.DataFrame) -> pd.Series:
    """eGFR below 60 only. Computed from creatinine, so any model that takes creatinine is circular on this label."""
    egfr = egfr_ckd_epi_2021(frame["creatinine"], frame["age"], frame["male"])
    return pd.Series(np.where(egfr.isna(), np.nan, (egfr < EGFR_CKD).astype(float)), index=frame.index)


LABELLERS = {
    "diabetes": _diabetes_label,
    "diabetes_a1c": _diabetes_a1c_label,
    "heart": _heart_label,
    "kidney": _kidney_label,
    "kidney_albuminuria": _albuminuria_label,
    "kidney_low_egfr": _low_egfr_label,
}


def load_nhanes() -> pd.DataFrame:
    """The committed adult table with out-of-limit values blanked and the `glucose` input defined as serum glucose."""
    frame = pd.read_csv(NHANES_FILE)
    frame["glucose"] = frame["serumGlucose"]
    return _within_limits(frame)


def labelled(condition: str, frame: pd.DataFrame | None = None) -> tuple[pd.DataFrame, pd.Series]:
    """Rows whose label could be determined, and the 0/1 label. Predictors are chosen by the caller."""
    frame = load_nhanes() if frame is None else frame
    label = LABELLERS[condition](frame)
    keep = label.notna()
    return frame[keep].reset_index(drop=True), label[keep].astype(int).reset_index(drop=True)
