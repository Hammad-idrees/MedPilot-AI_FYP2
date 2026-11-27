"""Download public CDC NHANES files and write one compact adult table to data/nhanes/.

NHANES public-use data, CDC/NCHS, used under the NCHS Data User Agreement (statistical reporting and analysis only; no
attempt to identify any person; no linking to identifiable data). CDC-authored material is public domain under CDC's agency
materials policy, but the Data User Agreement is the governing terms of use.
Suggested citation: Centers for Disease Control and Prevention (CDC). National Center for Health Statistics (NCHS). National
Health and Nutrition Examination Survey Data. Hyattsville, MD: U.S. Department of Health and Human Services, Centers for
Disease Control and Prevention, 2011-2018.

Cycles 2011-12 to 2017-18 are used (all pre-pandemic, all carry the non-Hispanic Asian code RIDRETH3 = 6).

Known data caveats (documented, not corrected):
- Serum creatinine (LBXSCR) changed assay. 2011-12 to 2015-16 are Jaffe, IDMS-standardised (Beckman DxC800); 2017-18 is
  enzymatic (Roche Cobas 6000). NCHS publishes a bridging equation (DxC = 1.051 x Cobas - 0.06945 mg/dL, 2015-16 vs 2017-18
  bridging study). It is NOT applied here: measured effect is small (15 kidney-label flips and 21 eGFR < 60 flips among the 5,533
  adults of 2017-18; pooled eGFR < 60 7.75% -> 7.65% if applied), and the raw values stay traceable to the CDC files.
- Fasting glucose (LBXGLU) is only valid for the fasting subsample: WTSAF2YR > 0 (8 to < 24 hours fasting with a lab result). Other
  adults have an LBXGLU value but were not fasting, so it is blanked.
- The table carries the survey design so that population estimates and design-aware intervals are possible:
  `weight` = WTMEC2YR / 4 (examination weight, four pooled 2-year cycles), `fastingWeight` = WTSAF2YR / 4 (fasting-subsample
  weight, blank outside the subsample), `stratum` = SDMVSTRA and `psu` = SDMVPSU (masked variance units). Strata and PSUs are
  only unique within a cycle: the unique stratum is (cycle, stratum) and the unique PSU is (cycle, stratum, psu). They are public-use
  variance variables, not identifiers. The main models are fitted unweighted; see the validation report for the weighted comparison.

The downloaded files are untrusted data: they are only ever parsed as SAS transport (XPT) with pandas, never
executed, and are kept in a directory of their own outside the repository.

Usage (from the ai-engine folder):
    python training/fetch_nhanes.py --raw-dir <empty folder outside the repo>
The committed table lets Docker builds and tests run offline; this script is only needed to regenerate it.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
import urllib.request
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from risk_engine.nhanes import CREATININE_ASSAY_NOTE, FASTING_NOTE, NHANES_CITATION, NHANES_LICENCE, SURVEY_NOTE  # noqa: E402

BASE_URL = "https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/{year}/DataFiles/{name}_{suffix}.xpt"
CYCLES = {"2011-2012": ("2011", "G"), "2013-2014": ("2013", "H"), "2015-2016": ("2015", "I"), "2017-2018": ("2017", "J")}
FILES = ["DEMO", "BMX", "BPX", "GHB", "GLU", "TCHOL", "HDL", "BIOPRO", "CBC", "ALB_CR", "DIQ", "MCQ"]
MAX_BYTES = 60 * 1024 * 1024
OUT_DIR = Path(__file__).resolve().parent.parent / "data" / "nhanes"
OUT_FILE = OUT_DIR / "nhanes_adults.csv"

# Columns taken from each file (names verified against the CDC codebooks, see docs/ML_VALIDATION_REPORT.md).
COLUMNS = {
    "DEMO": ["SEQN", "RIAGENDR", "RIDAGEYR", "RIDRETH3", "WTMEC2YR", "SDMVPSU", "SDMVSTRA"],
    "BMX": ["SEQN", "BMXBMI"],
    "BPX": ["SEQN"] + [f"BPXSY{i}" for i in range(1, 5)] + [f"BPXDI{i}" for i in range(1, 5)],
    "GHB": ["SEQN", "LBXGH"],
    "GLU": ["SEQN", "WTSAF2YR", "LBXGLU"],  # WTSAF2YR > 0 marks the fasting subsample
    "TCHOL": ["SEQN", "LBXTC"],
    "HDL": ["SEQN", "LBDHDD"],
    "BIOPRO": ["SEQN", "LBXSCR", "LBXSBU", "LBXSGL", "LBXSNASI", "LBXSKSI"],
    "CBC": ["SEQN", "LBXHGB"],
    "ALB_CR": ["SEQN", "URDACT"],
    "DIQ": ["SEQN", "DIQ010"],
    "MCQ": ["SEQN", "MCQ160C", "MCQ160D", "MCQ160E"],
}
ASIAN_CODE = 6
POOLED_CYCLES = len(CYCLES)


def download(url: str, target: Path) -> None:
    if target.exists():
        return
    if not url.startswith("https://wwwn.cdc.gov/"):
        raise ValueError(f"Refusing to fetch {url}")
    with urllib.request.urlopen(url, timeout=120) as response:  # noqa: S310 - fixed https host checked above
        payload = response.read(MAX_BYTES + 1)
    if len(payload) > MAX_BYTES or not payload.startswith(b"HEADER RECORD"):
        raise ValueError(f"{url} is not a SAS transport file of a sensible size")
    target.write_bytes(payload)


def read_xpt(path: Path, wanted: list[str]) -> pd.DataFrame:
    frame = pd.read_sas(path, format="xport", encoding="utf-8")
    missing = [column for column in wanted if column not in frame.columns]
    if missing:
        raise KeyError(f"{path.name} lacks {missing}")
    numeric = frame[wanted].select_dtypes("number")
    frame.loc[:, numeric.columns] = numeric.mask(numeric.abs() < 1e-30)  # some SAS missing-value codes parse as ~5e-79
    return frame[wanted]


def mean_blood_pressure(frame: pd.DataFrame) -> pd.DataFrame:
    """Mean of the 2nd to 4th readings when there are at least two, otherwise the first reading (NHANES convention)."""
    result = pd.DataFrame({"SEQN": frame["SEQN"]})
    for out, prefix in [("systolicBp", "BPXSY"), ("diastolicBp", "BPXDI")]:
        readings = frame[[f"{prefix}{i}" for i in range(1, 5)]].replace(0, np.nan)  # 0 mmHg diastolic is a placeholder
        later = readings.iloc[:, 1:]
        result[out] = np.where(later.notna().sum(axis=1) >= 1, later.mean(axis=1), readings.iloc[:, 0])
    return result


def build_cycle(raw_dir: Path, label: str, year: str, suffix: str, manifest: dict) -> pd.DataFrame:
    tables = {}
    for name in FILES:
        file_name = f"{name}_{suffix}.xpt"
        path = raw_dir / file_name
        download(BASE_URL.format(year=year, name=name, suffix=suffix), path)
        manifest[file_name] = hashlib.sha256(path.read_bytes()).hexdigest()
        tables[name] = read_xpt(path, COLUMNS[name])
    tables["BPX"] = mean_blood_pressure(tables["BPX"])
    merged = tables["DEMO"]
    for name in FILES[1:]:
        merged = merged.merge(tables[name], on="SEQN", how="left")
    merged["cycle"] = label
    return merged


def fasting_glucose(glucose: pd.Series, fasting_weight: pd.Series) -> pd.Series:
    """LBXGLU is only a fasting value for the fasting subsample (WTSAF2YR > 0); for everyone else it is blanked."""
    return glucose.where(fasting_weight > 0)  # NaN weight (no lab result) compares False, so it is blanked too


def derive(merged: pd.DataFrame) -> pd.DataFrame:
    adults = merged[(merged["RIDAGEYR"] >= 18) & (merged["WTMEC2YR"] > 0)]  # adults who attended the examination
    yes = lambda column: adults[column].map({1.0: 1, 2.0: 0})  # noqa: E731 - 7 (refused) and 9 (don't know) stay missing
    table = pd.DataFrame(
        {
            "cycle": adults["cycle"],
            "age": adults["RIDAGEYR"],  # 80 means "80 or older"
            "male": (adults["RIAGENDR"] == 1).astype(int),
            "asian": (adults["RIDRETH3"] == ASIAN_CODE).astype(int),
            "bmi": adults["BMXBMI"],
            "systolicBp": adults["systolicBp"],
            "diastolicBp": adults["diastolicBp"],
            "totalCholesterol": adults["LBXTC"],
            "hdl": adults["LBDHDD"],
            "hba1c": adults["LBXGH"],
            "fastingGlucose": fasting_glucose(adults["LBXGLU"], adults["WTSAF2YR"]),  # fasting subsample only
            "serumGlucose": adults["LBXSGL"],  # biochemistry profile: all examined adults, fasting or not
            "creatinine": adults["LBXSCR"],  # Jaffe 2011-2016, enzymatic 2017-18 (not bridged, see module docstring)
            "urea": adults["LBXSBU"],
            "sodium": adults["LBXSNASI"],
            "potassium": adults["LBXSKSI"],
            "hemoglobin": adults["LBXHGB"],
            "acr": adults["URDACT"],
            "diabetesDx": adults["DIQ010"].map({1.0: 1, 2.0: 0, 3.0: 0}),  # "borderline" is not a diagnosis
            "chd": yes("MCQ160C"),
            "angina": yes("MCQ160D"),
            "heartAttack": yes("MCQ160E"),
            "weight": adults["WTMEC2YR"] / POOLED_CYCLES,  # examination weight for the 8-year pool
            "fastingWeight": (adults["WTSAF2YR"] / POOLED_CYCLES).where(adults["WTSAF2YR"] > 0),  # fasting subsample only
            "stratum": adults["SDMVSTRA"].astype(int),  # unique only within a cycle: use (cycle, stratum)
            "psu": adults["SDMVPSU"].astype(int),  # unique only within a stratum: use (cycle, stratum, psu)
        }
    )
    return table.round(3).reset_index(drop=True)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--raw-dir", required=True, type=Path, help="folder for the downloaded XPT files (outside the repository)")
    args = parser.parse_args()
    args.raw_dir.mkdir(parents=True, exist_ok=True)

    manifest: dict[str, str] = {}
    table = pd.concat([derive(build_cycle(args.raw_dir, label, *spec, manifest)) for label, spec in CYCLES.items()], ignore_index=True)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    table.to_csv(OUT_FILE, index=False)
    (OUT_DIR / "PROVENANCE.json").write_text(
        json.dumps(
            {
                "source": "CDC / National Center for Health Statistics, National Health and Nutrition Examination Survey",
                "licence": NHANES_LICENCE,
                "licenceNote": "CDC-authored material is public domain under CDC's agency materials policy; the NCHS Data User Agreement is the governing terms of use.",
                "citation": NHANES_CITATION,
                "urlPattern": BASE_URL,
                "cycles": list(CYCLES),
                "rawFileSha256": manifest,
                "rows": int(len(table)),
                "note": "Adults 18+ who attended the examination. Survey sequence numbers are dropped. Design columns: `weight` (WTMEC2YR / 4), `fastingWeight` (WTSAF2YR / 4, fasting subsample only), `stratum` (SDMVSTRA) and `psu` (SDMVPSU); strata and PSUs are unique only within a cycle. Used for weighted prevalence, the design-based bootstrap and the weighted-fit comparison; the main models are fitted unweighted.",
                "surveyNote": SURVEY_NOTE,
                "fastingGlucoseRule": FASTING_NOTE,
                "creatinineAssay": CREATININE_ASSAY_NOTE,
            },
            indent=2,
        ),
        encoding="utf-8",
    )
    print(f"{len(table)} adults, {int(table['asian'].sum())} non-Hispanic Asian -> {OUT_FILE}")


if __name__ == "__main__":
    sys.exit(main())
