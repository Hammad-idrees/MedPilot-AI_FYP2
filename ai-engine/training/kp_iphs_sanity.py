"""A weak sanity check of the NHANES diabetes cross-check logic on an open Pakistani dataset (KP-IPHS 2016-17).

Dataset: Khyber Pakhtunkhwa Integrated Public Health Survey 2016-17, Figshare doi 10.6084/m9.figshare.26364112.v1, CC BY 4.0,
file KP-IPHS-2017.sav. The raw file is NOT in the repository (download it yourself, put it in a folder of its own outside the
repo) and only aggregate results are written (data/external/kp_iphs_sanity.json, no individual rows).

What it can and cannot say (written into the report too):
- The only diabetes information is a SELF-REPORTED answer (about 28% of adults did not answer). Self-report misses undiagnosed
  diabetes, so the label is "told they have diabetes", not the NHANES label (which also counts HbA1c and fasting glucose).
- The survey has measured BMI and waist but no blood pressure, glucose or cholesterol, so it cannot test the glucose model or any
  input other than age, sex and BMI. The check refits the NHANES diabetes cross-check family on age, sex and BMI only, the same
  way the other external tests refit on shared inputs, and scores it here.
- It is not a population-representative sample here (no weights or design variables are used) and intervals resample people, so
  they are too narrow.
- Waist is recorded in a mix of centimetres and inches. Cleaning rule chosen here: a value under 60 is read as inches
  (x 2.54), 60 or more as centimetres; the result must lie between 50 and 200 cm or the waist is set to missing. The rule is a
  judgement (an adult waist under 60 cm is not plausible, an adult waist over 60 inches is rare) and is only used for one
  within-survey reference line, never by the NHANES-trained model.
- The file is untrusted data: it is read only as bytes by the small decoder below (nothing in it is executed).

Usage (from the ai-engine folder, after training):
    python -I training/kp_iphs_sanity.py --sav <folder>/KP-IPHS-2017.sav
"""
from __future__ import annotations

import argparse
import json
import struct
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.base import clone
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import StratifiedKFold, cross_val_predict
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from risk_engine.candidates import RANDOM_STATE  # noqa: E402
from risk_engine.datasets import load_crosscheck  # noqa: E402
from risk_engine.metrics import MIN_EVENTS_FOR_METRICS, bootstrap_ci, reportable, summarise  # noqa: E402
from risk_engine.schema import CROSSCHECK_SPECS, FEATURES  # noqa: E402
from risk_engine.training import MODEL_DIR  # noqa: E402
from risk_engine.validation import _baseline, _fit_refit  # noqa: E402

OUT_FILE = Path(__file__).resolve().parent.parent / "data" / "external" / "kp_iphs_sanity.json"
MISSING_CODE = 99999.0
MAX_SAV_BYTES = 100 * 1024 * 1024
MAX_CASES = 2_000_000
WANTED = ["AGE", "SEX", "BMI", "WAISTCIR", "DM"]
SOURCE = {
    "name": "Khyber Pakhtunkhwa Integrated Public Health Survey 2016-17 (KP-IPHS), file KP-IPHS-2017.sav",
    "doi": "10.6084/m9.figshare.26364112.v1",
    "licence": "CC BY 4.0",
}
SHARED = ["age", "male", "bmi"]


def read_sav(path: Path, wanted: list[str]) -> pd.DataFrame:
    """Reads numeric columns of a bytecode-compressed SPSS .sav as bytes. Only the record types of a plain data file are accepted."""
    data = path.read_bytes()
    if len(data) > MAX_SAV_BYTES or data[:4] != b"$FL2":
        raise ValueError("not an SPSS .sav file of a sensible size")
    _, _, compression, _, cases = struct.unpack("<iiiii", data[64:84])
    bias = struct.unpack("<d", data[84:92])[0]
    if compression != 1:
        raise ValueError("only bytecode-compressed files are supported")
    if not 0 < cases <= MAX_CASES:
        raise ValueError(f"implausible number of cases: {cases}")

    def count(value: int) -> int:
        """A count read from the file: never negative and never larger than the file itself."""
        if not 0 <= value <= len(data):
            raise ValueError("corrupt header: implausible count")
        return value

    pos, slots = 176, []  # one entry per 8-byte slot: the variable name, or None for the continuation of a long string
    while True:
        before = pos
        record = struct.unpack("<i", data[pos:pos + 4])[0]
        if record == 2:  # variable
            kind, has_label, n_missing = struct.unpack("<iii", data[pos + 4:pos + 16])
            name = data[pos + 24:pos + 32].decode("latin1").strip()
            pos += 32
            if has_label:
                pos += 4 + ((count(struct.unpack("<i", data[pos:pos + 4])[0]) + 3) // 4) * 4
            pos += 8 * count(abs(n_missing))
            slots.append(None if kind == -1 else name)
        elif record == 3:  # value labels, followed by the variables they apply to
            labels = count(struct.unpack("<i", data[pos + 4:pos + 8])[0])
            pos += 8
            for _ in range(labels):
                pos += 8 + ((data[pos + 8] + 1 + 7) // 8) * 8
                if pos > len(data):
                    raise ValueError("corrupt header: value labels run past the end of the file")
            if struct.unpack("<i", data[pos:pos + 4])[0] != 4:
                raise ValueError("corrupt header: value labels are not followed by their variable list")
            pos += 8 + count(struct.unpack("<i", data[pos + 4:pos + 8])[0]) * 4
        elif record == 6:
            pos += 8 + count(struct.unpack("<i", data[pos + 4:pos + 8])[0]) * 80
        elif record == 7:
            _, size, items = struct.unpack("<iii", data[pos + 4:pos + 16])
            pos += 16 + count(size) * count(items)
        elif record == 999:
            pos += 8
            break
        else:
            raise ValueError(f"unexpected record type {record}")
        if pos <= before or pos > len(data):  # every record must move forward and stay inside the file
            raise ValueError("corrupt header: a record does not advance or runs past the end of the file")
    if len(slots) * cases > 8 * len(data):  # a compressed value takes at least one bit in the 8-code bytecode stream
        raise ValueError("header declares more values than the file can hold")
    index = {name: i for i, name in enumerate(slots) if name in wanted}
    missing = [name for name in wanted if name not in index]
    if missing:
        raise KeyError(f"columns not found: {missing}")
    rows, row, cursor = [], [], pos
    while len(rows) < cases and cursor < len(data):
        codes = data[cursor:cursor + 8]
        cursor += 8
        for code in codes:
            if code == 0:
                continue
            if 1 <= code <= 251:
                row.append(code - bias)
            elif code == 252:
                cursor = len(data)
                break
            elif code == 253:
                value = struct.unpack("<d", data[cursor:cursor + 8])[0]
                row.append(np.nan if value < -1e300 else value)  # SPSS system-missing is -DBL_MAX
                cursor += 8
            elif code == 254:
                row.append(np.nan)
            else:
                row.append(np.nan)
            if len(row) == len(slots):
                rows.append(row)
                row = []
                if len(rows) >= cases:
                    break
    if len(rows) != cases:
        raise ValueError(f"file is truncated: {len(rows)} of {cases} cases decoded")
    table = np.array([[r[index[name]] for name in wanted] for r in rows], dtype=float)
    return pd.DataFrame(table, columns=wanted)


def clean_waist(waist: pd.Series) -> pd.Series:
    """Under 60 is read as inches, 60 or more as centimetres; outside 50 to 200 cm afterwards it is set to missing."""
    cm = waist.where(waist >= 60, waist * 2.54)
    return cm.where(cm.between(50, 200))


def prepare(raw: pd.DataFrame) -> tuple[pd.DataFrame, dict]:
    frame = raw.replace(MISSING_CODE, np.nan)
    counts = {"rows": int(len(frame))}
    frame = frame[frame["AGE"] >= FEATURES["age"]["min"]]
    counts["adults"] = int(len(frame))
    answered = frame["DM"].isin([1, 2])
    counts["answeredDiabetes"] = int(answered.sum())
    counts["diabetesNotAnswered"] = int((~answered).sum())
    table = pd.DataFrame(
        {
            "age": frame["AGE"].where(frame["AGE"].between(FEATURES["age"]["min"], FEATURES["age"]["max"])),
            "male": frame["SEX"].map({1.0: 1.0, 2.0: 0.0}),
            "bmi": frame["BMI"].where(frame["BMI"].between(FEATURES["bmi"]["min"], FEATURES["bmi"]["max"])),
            "waist": clean_waist(frame["WAISTCIR"]),
            "diabetes": frame["DM"].map({1.0: 1.0, 2.0: 0.0}),
        }
    )
    waist_raw = frame["WAISTCIR"]
    counts["waistReadAsInches"] = int(((waist_raw > 0) & (waist_raw < 60)).sum())
    counts["waistKept"] = int(table["waist"].notna().sum())
    complete = table[["age", "male", "bmi", "diabetes"]].notna().all(axis=1)
    counts["completeCases"] = int(complete.sum())
    counts["events"] = int(table.loc[complete, "diabetes"].sum())
    return table[complete].reset_index(drop=True), counts


def _within_survey_reference(table: pd.DataFrame) -> dict:
    """Five-fold cross-validated AUROC of a logistic regression fitted on this survey itself: what these inputs can do here at best."""
    y = table["diabetes"].astype(int)
    out = {}
    for name, features in {"age+sex+bmi": ["age", "male", "bmi"], "age+sex+bmi+waist": ["age", "male", "bmi", "waist"]}.items():
        subset = table[features + ["diabetes"]].dropna()
        pipeline = make_pipeline(StandardScaler(), LogisticRegression(C=1.0, max_iter=2000))
        predictions = cross_val_predict(clone(pipeline), subset[features], subset["diabetes"].astype(int), cv=StratifiedKFold(5, shuffle=True, random_state=RANDOM_STATE), method="predict_proba")[:, 1]
        out[name] = {"n": int(len(subset)), "events": int(subset["diabetes"].sum()), "auc": summarise(subset["diabetes"].astype(int).to_numpy(), predictions)["auc"]}
    return out


def evaluate(table: pd.DataFrame, card: dict) -> dict:
    """The NHANES diabetes family refitted on age, sex and BMI (as the card was fitted: weighted or not) scored on KP-IPHS."""
    spec = CROSSCHECK_SPECS["diabetes_nhanes"]
    x, y, nhanes = load_crosscheck("diabetes_nhanes")
    weights = nhanes["weight"].to_numpy(dtype=float) if card["weighting"]["decision"]["choice"] == "weighted" else None
    model = _fit_refit(SHARED, card["selected_model"], spec, x, y, weights)
    baseline = _baseline(["age", "bmi"], x, y, weights)
    y_kp = table["diabetes"].astype(int).to_numpy()
    model_p, baseline_p = model(table), baseline(table)
    groups = {"all adults": np.ones(len(table), dtype=bool), "women": table["male"].to_numpy() == 0, "men": table["male"].to_numpy() == 1}
    result = {}
    for label, mask in groups.items():
        if not reportable(y_kp[mask]):
            result[label] = {"status": "not reported", "n": int(mask.sum()), "events": int(y_kp[mask].sum()), "reason": f"fewer than {MIN_EVENTS_FOR_METRICS} events or non-events"}
            continue
        entry = {"status": "reported", "model": {**summarise(y_kp[mask], model_p[mask]), "ci95": bootstrap_ci(y_kp[mask], model_p[mask], 200)},
                 "baseline": {**summarise(y_kp[mask], baseline_p[mask]), "ci95": bootstrap_ci(y_kp[mask], baseline_p[mask], 200)},
                 "meanPredicted": round(float(model_p[mask].mean()), 4), "observed": round(float(y_kp[mask].mean()), 4)}
        result[label] = entry
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--sav", required=True, type=Path, help="path to KP-IPHS-2017.sav (outside the repository)")
    parser.add_argument("--output", type=Path, default=OUT_FILE)
    args = parser.parse_args()
    card = json.loads((MODEL_DIR / "model_cards.json").read_text(encoding="utf-8"))["diabetes"]["crossCheck"]
    table, counts = prepare(read_sav(args.sav, WANTED))
    result = {
        "source": SOURCE,
        "counts": counts,
        "ageRange": [float(table["age"].min()), float(table["age"].max())],
        "womenShare": round(float((table["male"] == 0).mean()), 3),
        "waistRule": "under 60 read as inches (x 2.54), 60 or more as centimetres; outside 50-200 cm set to missing",
        "refit": f"NHANES diabetes cross-check family ({card['selected_model']}, {card['weighting']['decision']['choice']} fit) refitted on age, sex and BMI",
        "tests": evaluate(table, card),
        "withinSurveyReference": _within_survey_reference(table),
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, indent=2), encoding="utf-8")
    print(f"Wrote {args.output}")
    print(json.dumps({k: result[k] for k in ("counts", "tests", "withinSurveyReference")}, indent=1)[:3500])


if __name__ == "__main__":
    main()
