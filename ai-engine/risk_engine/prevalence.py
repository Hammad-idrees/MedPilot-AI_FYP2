"""Age-standardised, survey-weighted prevalence from the NHANES table, checked against published NCHS figures.

A sanity check of the committed table and of the labels used here: if weighted, age-standardised diabetes prevalence per
cycle is close to what NCHS publishes, the weights, the fasting subsample rule and the definitions are probably right.

Method: adults 20 and over, direct standardisation to the 2000 US population in the groups 20-39, 40-59, 60+ (survey.py),
survey weights, 95% interval from a design-based Rao-Wu bootstrap (400 replicates). Definitions follow NCHS Data Brief No. 516:
  diagnosed: told by a doctor or health professional (DIQ010 = yes; "borderline" is not a diagnosis here);
  undiagnosed: not diagnosed and (fasting plasma glucose >= 126 mg/dL or HbA1c >= 6.5%);
  total: diagnosed or undiagnosed.
NCHS weights the diabetes estimates with the FASTING weight (WTSAF2YR), so the comparable rows use the fasting subsample and
`fastingWeight`. Differences from the brief that are NOT removed here: NCHS adjusts fasting glucose with regression equations for
assay changes (not applied); pregnant women are excluded by NCHS (pregnancy status is not in this table); NCHS used
Taylor-series standard errors (this uses a bootstrap); the last period of the brief is 2017 to March 2020 (pre-pandemic cycle
2019-20 files included), whereas this table has 2017-2018 only.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from .nhanes import ACR_ALBUMINURIA, EGFR_CKD, FASTING_GLUCOSE_DIABETES, HBA1C_DIABETES, NHANES_FILE, egfr_ckd_epi_2021
from .survey import prevalence_with_design_interval

MIN_AGE = 20
# NCHS Data Brief No. 516 (November 2024), data table for Figure 5 (age-adjusted, adults 20+, fasting weights): % (95% CI).
# The 2017-2020 row is the 2017-March 2020 pooled period.
PUBLISHED = {
    "total diabetes": {"2011-2012": (12.5, 9.9, 15.5), "2013-2014": (13.0, 11.3, 15.0), "2015-2016": (14.9, 12.7, 17.3), "2017-2018": (14.8, 13.1, 16.7)},
    "diagnosed diabetes": {"2011-2012": (8.5, 6.4, 11.0), "2013-2014": (9.3, 7.8, 11.0), "2015-2016": (10.0, 8.4, 11.9), "2017-2018": (10.6, 9.1, 12.2)},
    "undiagnosed diabetes": {"2011-2012": (4.0, 2.8, 5.4), "2013-2014": (3.7, 3.0, 4.6), "2015-2016": (4.8, 3.4, 6.6), "2017-2018": (4.2, 3.6, 4.9)},
}
PUBLISHED_SOURCE = "NCHS Data Brief No. 516 (Gwira, Fryar, Gu; November 2024), data table for Figure 5; the last row is 2017-March 2020"


def load_raw_table() -> pd.DataFrame:
    """The committed table as it is (no clinical-limit blanking), restricted to adults 20 and over."""
    frame = pd.read_csv(NHANES_FILE)
    return frame[frame["age"] >= MIN_AGE].reset_index(drop=True)


def _flags(frame: pd.DataFrame) -> pd.DataFrame:
    diagnosed = frame["diabetesDx"]
    abnormal = (frame["hba1c"] >= HBA1C_DIABETES) | (frame["fastingGlucose"] >= FASTING_GLUCOSE_DIABETES)
    egfr = egfr_ckd_epi_2021(frame["creatinine"], frame["age"], frame["male"])
    return pd.DataFrame(
        {
            "diagnosed": (diagnosed == 1).astype(float).where(diagnosed.notna()),
            "undiagnosed": ((diagnosed == 0) & abnormal).astype(float).where(diagnosed.notna()),
            "total": (((diagnosed == 1) | abnormal)).astype(float).where(diagnosed.notna()),
            "albuminuria": (frame["acr"] >= ACR_ALBUMINURIA).astype(float).where(frame["acr"].notna()),
            "lowEgfr": (egfr < EGFR_CKD).astype(float).where(egfr.notna()),
        },
        index=frame.index,
    )


# name, flag column, population ("fasting" = fasting subsample with a fasting glucose, fasting weight; "exam" = all examined adults, exam weight)
INDICATORS = [
    ("total diabetes", "total", "fasting"),
    ("diagnosed diabetes", "diagnosed", "fasting"),
    ("undiagnosed diabetes", "undiagnosed", "fasting"),
    ("diagnosed diabetes, all examined adults", "diagnosed", "exam"),
    ("albuminuria (ACR 30 mg/g or more)", "albuminuria", "exam"),
    ("eGFR below 60 (CKD-EPI 2021)", "lowEgfr", "exam"),
]


def prevalence_table(frame: pd.DataFrame | None = None, repeats: int = 400) -> list[dict]:
    """One row per indicator and cycle (and a pooled row): standardised percent, interval, n and the published figure if there is one."""
    frame = load_raw_table() if frame is None else frame[frame["age"] >= MIN_AGE].reset_index(drop=True)
    flags = _flags(frame)
    rows = []
    for name, column, population in INDICATORS:
        if population == "fasting":
            usable = frame["fastingWeight"].notna() & frame["fastingGlucose"].notna() & flags[column].notna()
            weights = frame["fastingWeight"]
        else:
            usable = flags[column].notna() & (frame["weight"] > 0)
            weights = frame["weight"]
        for cycle in [*sorted(frame["cycle"].unique()), "all four cycles"]:
            chosen = usable & ((frame["cycle"] == cycle) if cycle != "all four cycles" else True)
            subset = frame[chosen].reset_index(drop=True)
            if len(subset) == 0:
                continue
            result = prevalence_with_design_interval(subset, flags.loc[chosen, column].to_numpy(), weights[chosen].to_numpy(dtype=float), repeats=repeats)
            published = PUBLISHED.get(name, {}).get(cycle)
            rows.append(
                {
                    "indicator": name,
                    "cycle": cycle,
                    "n": result["n"],
                    "percent": round(100 * result["estimate"], 1),
                    "ci95": [round(100 * result["low"], 1), round(100 * result["high"], 1)],
                    "published": None if published is None else {"percent": published[0], "ci95": [published[1], published[2]]},
                    "differencePoints": None if published is None else round(100 * result["estimate"] - published[0], 1),
                    "withinPublishedCi": None if published is None else bool(published[1] <= 100 * result["estimate"] <= published[2]),
                }
            )
    return rows


# CDC Chronic Kidney Disease Surveillance System (wwwn.cdc.gov/KDSS), NHANES 2017-March 2020, adults 18+, CRUDE (not age-standardised):
# albuminuria 10.2%; CKD (eGFR < 60 or albuminuria) 13.9%. One-time measurements. Different period and slightly different eGFR handling.
KDSS_CRUDE = {"albuminuria (ACR 30 mg/g or more), crude, adults 18+": 10.2, "CKD (eGFR below 60 or ACR 30 mg/g or more), crude, adults 18+": 13.9}


def kidney_crude_comparison(frame: pd.DataFrame | None = None) -> list[dict]:
    """Crude survey-weighted kidney prevalences for adults 18+ in 2017-2018, beside the CDC KDSS figures for 2017-March 2020."""
    frame = pd.read_csv(NHANES_FILE) if frame is None else frame
    frame = frame[(frame["cycle"] == "2017-2018") & (frame["weight"] > 0)].reset_index(drop=True)
    flags = _flags(frame)
    ckd = ((flags["lowEgfr"] == 1) | (flags["albuminuria"] == 1)).astype(float).where(flags["lowEgfr"].notna() & flags["albuminuria"].notna())
    out = []
    for name, series in zip(KDSS_CRUDE, [flags["albuminuria"], ckd]):
        usable = series.notna()
        out.append({"indicator": name, "cycle": "2017-2018", "n": int(usable.sum()), "percent": round(100 * float(np.average(series[usable], weights=frame.loc[usable, "weight"])), 1), "published": KDSS_CRUDE[name]})
    return out
