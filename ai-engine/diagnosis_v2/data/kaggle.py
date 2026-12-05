"""The two Kaggle datasets mapped to Diagnosis 2.0's columns (v1 used the same files: diagnosis_engine/data.py).

itachi  "Disease Symptom Prediction" (dataset.csv, CC BY-SA 4.0): a disease and up to 17 symptom names per row;
        each disease is one symptom list with one symptom left out per row, so only the distinct rows are kept.
s2d     "Symptom2Disease" (Symptom2Disease.csv, CC0): 50 patient-style sentences per disease, turned into symptoms by
        the same matcher the application uses (with the v2 vocabulary).

Splits. s2d is split by position within each disease: the first 20 sentences (read while writing the patterns) go to
training, sentences 20-29 to validation and 30-49 to the test, so the test sentences were never read. itachi rows are
split about 70/15/15 at random within each disease, with at least one validation and one test case each: after removing
copies itachi has only about 5 distinct cases per disease (126 for all 15 diseases).
History items are unknown for these sources and stored as missing, except obesity, which itachi lists as a symptom.
"""
from __future__ import annotations

import hashlib
from pathlib import Path

import numpy as np
import pandas as pd

from diagnosis_engine.data import ITACHI_DISEASES as V1_ITACHI_DISEASES
from diagnosis_engine.data import ITACHI_SYMPTOMS as V1_ITACHI_SYMPTOMS
from diagnosis_engine.data import S2D_DISEASES as V1_S2D_DISEASES
from diagnosis_engine.matcher import SymptomMatcher, normalise

from .vocabulary import EXTRA_WORDS, HISTORY_IDS, SUPPRESSES, SYMPTOMS, SYMPTOM_IDS

ITACHI_DISEASES = {**V1_ITACHI_DISEASES, "Fungal infection": "fungal_infection", "Diabetes": "diabetes"}
S2D_DISEASES = {**V1_S2D_DISEASES, "Fungal infection": "fungal_infection", "diabetes": "diabetes"}

ITACHI_SYMPTOMS = {
    **{k: v for k, v in V1_ITACHI_SYMPTOMS.items()},
    "dischromic _patches": ["skin_discolouration"],
    "nodal_skin_eruptions": ["skin_bumps"],
    "increased_appetite": ["excessive_hunger"],
    "polyuria": ["polyuria"],
    "restlessness": ["anxiety_panic"],
    # a blood-sugar result, not a symptom: lab values enter through the evidence stage, and here it would give the answer away
    "irregular_sugar_level": [],
    "obesity": [],  # recorded as the history item hx_obesity instead
}
for _sid in SYMPTOM_IDS:
    ITACHI_SYMPTOMS.setdefault(_sid, [_sid])
ITACHI_HISTORY = {"obesity": "hx_obesity"}

S2D_TRAIN_BELOW, S2D_VALIDATE_BELOW = 20, 30
ITACHI_SHARES = (0.70, 0.15)  # train, validate; the rest is test


def v2_matcher() -> SymptomMatcher:
    return SymptomMatcher(symptoms=SYMPTOMS, suppresses=SUPPRESSES, extra_words=EXTRA_WORDS)


def _row_id(source: str, key: str) -> str:
    return f"{source}:{hashlib.sha1(key.encode('utf-8')).hexdigest()[:12]}"


def _record(label: str, symptoms: frozenset, history: dict[str, int], source: str, split: str, row_id: str) -> dict:
    record = {s: int(s in symptoms) for s in SYMPTOM_IDS}
    record.update({h: history.get(h, pd.NA) for h in HISTORY_IDS})
    record.update(label=label, source=source, split=split, row_id=row_id, age=pd.NA, sex=pd.NA,
                  ddx_condition=pd.NA, ddx_evidences=pd.NA)
    return record


def load_itachi(raw_dir: Path, seed: int = 11) -> tuple[list[dict], dict]:
    raw = pd.read_csv(raw_dir / "dataset.csv")
    raw["Disease"] = raw["Disease"].astype(str).str.strip()
    columns = [c for c in raw.columns if c.startswith("Symptom")]
    kept = raw[raw["Disease"].isin(ITACHI_DISEASES)]
    cases, unknown = set(), set()
    for _, r in kept.iterrows():
        symptoms, history = set(), set()
        for value in r[columns]:
            if isinstance(value, str) and value.strip():
                name = value.strip()
                if name not in ITACHI_SYMPTOMS:
                    unknown.add(name)
                    continue
                symptoms.update(ITACHI_SYMPTOMS[name])
                if name in ITACHI_HISTORY:
                    history.add(ITACHI_HISTORY[name])
        cases.add((ITACHI_DISEASES[r["Disease"]], frozenset(symptoms), frozenset(history)))
    if unknown:
        raise ValueError(f"itachi symptoms with no mapping: {sorted(unknown)}")
    rng = np.random.default_rng(seed)
    records = []
    for label in sorted({c[0] for c in cases}):
        group = sorted((c for c in cases if c[0] == label), key=lambda c: sorted(c[1]))
        order = rng.permutation(len(group))
        # at least one validation and one test case per disease (itachi has only ~5 distinct cases for most diseases)
        n_validate = max(1, int(round(len(group) * ITACHI_SHARES[1])))
        n_test = max(1, int(round(len(group) * (1 - sum(ITACHI_SHARES)))))
        n_train = len(group) - n_validate - n_test
        for rank, i in enumerate(order):
            _, symptoms, history = group[i]
            split = "train" if rank < n_train else "validate" if rank < n_train + n_validate else "test"
            key = label + "|" + ",".join(sorted(symptoms)) + "|" + ",".join(sorted(history))
            records.append(_record(label, symptoms, {h: 1 for h in history}, "itachi", split, _row_id("itachi", key)))
    stats = {"rows_for_these_diseases": int(len(kept)), "distinct_cases_used": len(records),
             "duplicates_removed": int(len(kept) - len(records))}
    return records, stats


def load_s2d(raw_dir: Path, matcher: SymptomMatcher, min_symptoms: int) -> tuple[list[dict], dict]:
    raw = pd.read_csv(raw_dir / "Symptom2Disease.csv")
    raw = raw[raw["label"].isin(S2D_DISEASES)].copy()
    raw["position"] = raw.groupby("label").cumcount()
    raw["norm"] = raw["text"].map(normalise)
    duplicates = int(raw.duplicated(["label", "norm"]).sum())
    raw = raw.drop_duplicates(["label", "norm"])
    records, too_few, counts = [], 0, {"train": [], "validate": [], "test": []}
    for _, r in raw.iterrows():
        symptoms = frozenset(matcher.match_text(r["text"]).present)
        position = int(r["position"])
        split = "train" if position < S2D_TRAIN_BELOW else "validate" if position < S2D_VALIDATE_BELOW else "test"
        counts[split].append(len(symptoms))
        if len(symptoms) < min_symptoms:
            too_few += 1
            continue
        records.append(_record(S2D_DISEASES[r["label"]], symptoms, {}, "s2d", split, _row_id("s2d", r["norm"])))
    stats = {
        "sentences": int(len(raw)), "duplicate_sentences_removed": duplicates, "dropped_fewer_than_min_symptoms": too_few,
        "cases_used": len(records),
        # how well the matcher reads sentences: development (read while writing patterns) vs never read
        "matcher_coverage": {
            name: {"sentences": len(n), "with_at_least_min_symptoms": round(float(np.mean([x >= min_symptoms for x in n])), 4),
                   "mean_symptoms": round(float(np.mean(n)), 2)}
            for name, n in (("development", counts["train"]), ("unseen", counts["validate"] + counts["test"]))
        },
    }
    return records, stats
