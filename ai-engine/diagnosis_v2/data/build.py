"""Builds the Diagnosis 2.0 dataset: 30 diseases, train / validate / test, with quality checks.

Sources and splits
  DDXPlus  official train / validate / test splits, sampled per disease (DDX_PER_DISEASE).
  itachi   distinct rows, 70/15/15 per disease.
  s2d      by sentence position (the test sentences were never read while writing the matcher's patterns).
  synthetic  patients sampled from cited symptom-frequency tables for the 11 Kaggle-only diseases: training only.

Output (data/processed/diagnosis_v2/): train.parquet, validate.parquet, test.parquet, summary.json, and the
DDXPlus mapping document (diagnosis_v2/data/DDXPLUS_MAPPING.md, generated so it always matches the code).
"""
from __future__ import annotations

import hashlib
import json
import urllib.request
from pathlib import Path

import pandas as pd

from . import ddxplus, kaggle, synthetic
from .diseases import DISEASE_IDS, DISEASE_LABELS, DISEASES
from .vocabulary import HISTORY_IDS, HISTORY_LABELS, NEW_SYMPTOM_IDS, SYMPTOM_IDS, SYMPTOM_LABELS

ROOT = Path(__file__).resolve().parents[2]
RAW_DIR = ROOT / "data" / "raw"
OUT_DIR = ROOT / "data" / "processed" / "diagnosis_v2"
MAPPING_DOC = Path(__file__).resolve().parent / "DDXPLUS_MAPPING.md"

MIN_SYMPTOMS = 2
DDX_PER_DISEASE = {"train": 2000, "validate": 300, "test": 1000}
SEED = 2026
THIN_TEST = 30  # a disease with fewer test cases than this is reported: its test accuracy is imprecise

# figshare article 20043374 (CC BY 4.0); the checksums are figshare's own
DDX_DOWNLOADS = {
    "release_train_patients.zip": ("https://ndownloader.figshare.com/files/40495568", "f75a78420ccb061951daa4db2d62139b"),
    "release_validate_patients.zip": ("https://ndownloader.figshare.com/files/40495571", "e4db88e9082f18410de6fd0cb7e74d18"),
    "release_test_patients.zip": ("https://ndownloader.figshare.com/files/40495565", "6fd53d331cf19ed4439bf4f46b92ee94"),
}


def md5(path: Path) -> str:
    digest = hashlib.md5()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def download_ddxplus(ddx_dir: Path) -> None:
    """Downloads the missing splits (about 180 MB in all) and checks each against figshare's MD5."""
    ddx_dir.mkdir(parents=True, exist_ok=True)
    for name, (url, checksum) in DDX_DOWNLOADS.items():
        path = ddx_dir / name
        if not path.exists():
            print(f"downloading {name} ...")
            urllib.request.urlretrieve(url, path)
        if md5(path) != checksum:
            raise ValueError(f"{name}: checksum mismatch (delete it and download again)")


def _frame(records: list[dict]) -> pd.DataFrame:
    frame = pd.DataFrame.from_records(records)
    frame[SYMPTOM_IDS] = frame[SYMPTOM_IDS].astype("int8")
    frame[HISTORY_IDS] = frame[HISTORY_IDS].astype("Int8")  # 1 / 0 / missing (unknown for the Kaggle sources)
    frame["age"] = frame["age"].astype("Int16")
    for column in ("label", "source", "split", "sex", "ddx_condition", "ddx_evidences", "row_id"):
        frame[column] = frame[column].astype("string")
    return frame


def quality_checks(frame: pd.DataFrame) -> dict:
    """Hard failures raise; findings that need a note in the report are returned."""
    if set(frame["label"]) - set(DISEASE_IDS):
        raise ValueError(f"unknown labels {set(frame['label']) - set(DISEASE_IDS)}")
    if frame["row_id"].duplicated().any():
        raise ValueError("a case appears twice (or in two splits)")
    for split in ("train", "validate", "test"):
        missing = set(DISEASE_IDS) - set(frame.loc[frame["split"] == split, "label"])
        if missing:
            raise ValueError(f"{split} split has no cases of {sorted(missing)}")
    if (frame[SYMPTOM_IDS].sum(axis=1) < MIN_SYMPTOMS).any():
        raise ValueError("a case has fewer than the minimum number of symptoms")
    if (frame.loc[frame["source"] == "synthetic", "split"] != "train").any():
        raise ValueError("synthetic patients must only be used for training")
    ddx = frame["source"] == "ddx"
    if frame.loc[ddx, HISTORY_IDS].isna().any().any():
        raise ValueError("DDXPlus cases must have every history item answered")
    # itachi rows are near-copies of each other; an identical one in train and test would inflate the test score
    itachi = frame[frame["source"] == "itachi"]
    keys = {split: {tuple(r) for r in itachi.loc[itachi["split"] == split, [*SYMPTOM_IDS, "label"]].itertuples(index=False)}
            for split in ("train", "test")}
    shared = keys["train"] & keys["test"]
    if shared:
        raise ValueError(f"{len(shared)} identical itachi cases in train and test")

    test_counts = frame[frame["split"] == "test"]["label"].value_counts()
    return {
        "thin_test_diseases": {d: int(test_counts.get(d, 0)) for d in DISEASE_IDS if test_counts.get(d, 0) < THIN_TEST},
        "symptoms_never_present": [s for s in SYMPTOM_IDS if frame[s].sum() == 0],
        "history_never_present": [h for h in HISTORY_IDS if int(frame[h].eq(1).sum()) == 0],
    }


def build(raw_dir: Path = RAW_DIR, out_dir: Path = OUT_DIR, per_disease: dict[str, int] | None = None,
          seed: int = SEED, write_doc: bool = True, synthetic_per_disease: int = synthetic.PER_DISEASE) -> tuple[pd.DataFrame, dict]:
    per_disease = per_disease or DDX_PER_DISEASE
    matcher = kaggle.v2_matcher()
    itachi, itachi_stats = kaggle.load_itachi(raw_dir)
    s2d, s2d_stats = kaggle.load_s2d(raw_dir, matcher, MIN_SYMPTOMS)
    records, ddx_stats = itachi + s2d, {}
    for i, (split, n) in enumerate(per_disease.items()):
        picked, sample_stats = ddxplus.sample_split(raw_dir / "ddxplus", split, n, seed + i)
        rows, convert_stats = ddxplus.to_records(picked, split, MIN_SYMPTOMS)
        records += rows
        ddx_stats[split] = {**sample_stats, **convert_stats, "cases_used": len(rows)}
    records += synthetic.generate(synthetic_per_disease, seed)
    frame = _frame(records)
    findings = quality_checks(frame)
    similarity = synthetic.similarity_to_real(frame)
    findings["synthetic_similarity_to_real"] = similarity
    findings["synthetic_low_similarity"] = {d: synthetic.LOW_SIMILARITY_NOTES.get(d, "UNEXPLAINED: check the table")
                                           for d, v in similarity.items() if v < synthetic.SIMILARITY_WARN}

    counts = frame.groupby(["label", "split"]).size().unstack(fill_value=0)[["train", "validate", "test"]]
    by_source = frame.groupby(["label", "source"]).size().unstack(fill_value=0)
    summary = {
        "diseases": len(DISEASE_IDS),
        "symptoms": len(SYMPTOM_IDS), "new_symptoms": NEW_SYMPTOM_IDS, "history_items": len(HISTORY_IDS),
        "cases": {s: int((frame["split"] == s).sum()) for s in ("train", "validate", "test")},
        "per_disease": {d: {**{k: int(v) for k, v in counts.loc[d].items()},
                            "by_source": {k: int(v) for k, v in by_source.loc[d].items() if v}} for d in DISEASE_IDS},
        "mean_symptoms_per_case": {src: round(float(g[SYMPTOM_IDS].sum(axis=1).mean()), 2)
                                   for src, g in frame.groupby("source")},
        "sources": {"itachi": itachi_stats, "s2d": s2d_stats, "ddxplus": ddx_stats},
        "settings": {"min_symptoms": MIN_SYMPTOMS, "ddx_per_disease": per_disease,
                     "synthetic_per_disease": synthetic_per_disease, "seed": seed},
        "quality": findings,
    }
    out_dir.mkdir(parents=True, exist_ok=True)
    for split in ("train", "validate", "test"):
        frame[frame["split"] == split].reset_index(drop=True).to_parquet(out_dir / f"{split}.parquet", index=False)
    (out_dir / "summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    if write_doc:
        MAPPING_DOC.write_text(mapping_document(raw_dir / "ddxplus"), encoding="utf-8")
    return frame, summary


# ---------------------------------------------------------------- the mapping document

def mapping_document(ddx_dir: Path) -> str:
    evidences = json.loads((ddx_dir / "release_evidences.json").read_text(encoding="utf-8"))

    def question(code: str) -> str:
        return evidences[code]["question_en"].replace("|", "/").strip() if code in evidences else "(not in this release)"

    lines = [
        "# DDXPlus -> Diagnosis 2.0 mapping",
        "",
        "Generated by `training/build_diagnosis_v2_data.py` from `diagnosis_v2/data/ddxplus.py`; do not edit by hand.",
        "",
        "## Conditions",
        "",
        "| DDXPlus condition | Our disease |",
        "|---|---|",
        *[f"| {name} | {DISEASE_LABELS[d]} (`{d}`) |" for name, d in ddxplus.DDX_DISEASES.items()],
        "",
        "Diseases from the Kaggle datasets only: "
        + ", ".join(f"{d['label']}" for d in DISEASES if "ddx" not in d["sources"]) + ".",
        "",
        "## Symptom codes",
        "",
        "| Code | DDXPlus question | Our symptom(s) |",
        "|---|---|---|",
        *[f"| {c} | {question(c)} | {', '.join(SYMPTOM_LABELS[s] for s in ss)} |"
          for c, ss in sorted(ddxplus.EVIDENCE.items(), key=lambda x: int(x[0][2:]))],
        "",
        "## Pain and swelling (multi-part questions)",
        "",
        f"- **Where the pain is** ({ddxplus.PAIN_WHERE}):",
        *[f"  - {SYMPTOM_LABELS[s]}: " + ", ".join(sorted(
            evidences[ddxplus.PAIN_WHERE]["value_meaning"].get(v, {}).get("en", v)
            for v, t in ddxplus.PAIN_LOCATION.items() if t == s)) for s in sorted(set(ddxplus.PAIN_LOCATION.values()))],
        f"- **Where it spreads** ({ddxplus.PAIN_SPREADS}): to "
        + ", ".join(sorted(evidences[ddxplus.PAIN_SPREADS]["value_meaning"].get(v, {}).get("en", v) for v in ddxplus.RADIATING))
        + f" -> {SYMPTOM_LABELS['pain_radiating']}.",
        f"- **What it feels like** ({ddxplus.PAIN_CHARACTER}): heavy, in the chest -> {SYMPTOM_LABELS['chest_pressure']}.",
        f"- **Swelling** ({ddxplus.SWELLING} + {ddxplus.SWELLING_WHERE}): on the face -> {SYMPTOM_LABELS['facial_swelling']}.",
        "",
        "## History codes (risk factors and background)",
        "",
        "| Code | DDXPlus question | Our history item |",
        "|---|---|---|",
        *[f"| {c} | {question(c)} | {HISTORY_LABELS[h]} (`{h}`) |"
          for c, h in sorted(ddxplus.HISTORY_CODES.items(), key=lambda x: int(x[0][2:]))],
        "",
        "## Codes ignored on purpose",
        "",
        "| Code | DDXPlus question | Why |",
        "|---|---|---|",
        *[f"| {c} | {question(c)} | {why} |" for c, why in sorted(ddxplus.IGNORED.items(), key=lambda x: int(x[0][2:]))],
        "",
    ]
    handled = set(ddxplus.EVIDENCE) | set(ddxplus.HISTORY_CODES) | set(ddxplus.IGNORED) | ddxplus.STRUCTURED
    unused = sorted((c for c in evidences if c not in handled), key=lambda c: int(c[2:]))
    lines += [
        "## Codes not used by these conditions",
        "",
        f"{len(unused)} of the {len(evidences)} DDXPlus codes occur only in the 29 conditions we do not use: "
        + ", ".join(unused) + ".",
        "",
    ]
    return "\n".join(lines)
