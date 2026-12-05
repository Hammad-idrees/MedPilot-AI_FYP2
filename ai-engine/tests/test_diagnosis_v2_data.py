"""Diagnosis 2.0, Phase 1: the 30 diseases, the larger vocabulary, the DDXPlus mapping and the dataset checks.

Fast: nothing here builds the full dataset. The DDXPlus test split (19 MB, in the repo) is read once to prove that every
code of our 20 conditions has a rule.
"""
import ast
import json
import re
import zipfile
from collections import Counter
from pathlib import Path

import pandas as pd
import pytest

from diagnosis_engine.matcher import SymptomMatcher
from diagnosis_engine.vocabulary import DISEASE_IDS as V1_DISEASE_IDS
from diagnosis_engine.vocabulary import SYMPTOM_IDS as V1_SYMPTOM_IDS
from diagnosis_v2.data import ddxplus, kaggle
from diagnosis_v2.data.build import MAPPING_DOC, RAW_DIR, mapping_document, quality_checks
from diagnosis_v2.data.diseases import DISEASE_IDS, DISEASES
from diagnosis_v2.data.vocabulary import HISTORY_IDS, SUPPRESSES, SYMPTOM_IDS, SYMPTOMS

DDX_DIR = RAW_DIR / "ddxplus"
needs_ddx = pytest.mark.skipif(not (DDX_DIR / "release_test_patients.zip").exists(), reason="DDXPlus not downloaded")


# ---------------------------------------------------------------- diseases and vocabulary

def test_thirty_diseases_keeping_all_of_v1():
    assert len(DISEASE_IDS) == len(set(DISEASE_IDS)) == 30
    assert set(V1_DISEASE_IDS) <= set(DISEASE_IDS)
    assert all(d["urgency"] in {"routine", "urgent", "emergency"} and d["sources"] for d in DISEASES)


def test_vocabulary_is_a_superset_of_v1_and_consistent():
    assert len(SYMPTOM_IDS) == len(set(SYMPTOM_IDS))
    assert set(V1_SYMPTOM_IDS) <= set(SYMPTOM_IDS)
    for s in SYMPTOMS:
        re.compile("|".join(s["patterns"]))
        assert set(s.get("implies", [])) <= set(SYMPTOM_IDS), s["id"]
    for winner, losers in SUPPRESSES.items():
        assert {winner, *losers} <= set(SYMPTOM_IDS), winner
    assert not set(HISTORY_IDS) & set(SYMPTOM_IDS)


def test_v1_matcher_is_unchanged_by_default():
    assert set(SymptomMatcher().patterns) == set(V1_SYMPTOM_IDS)


@pytest.fixture(scope="module")
def matcher():
    return kaggle.v2_matcher()


@pytest.mark.parametrize("text, expected", [
    ("severe ear ache since last night", {"ear_pain"}),
    ("kaan me dard aur bukhar", {"ear_pain", "fever"}),
    ("crushing pressure in my chest spreading to my left arm", {"chest_pressure", "chest_pain", "pain_radiating"}),
    ("chest pain even at rest and sweating", {"chest_pain_at_rest", "chest_pain", "sweating"}),
    ("wheezing at night", {"wheezing", "breathlessness"}),
    ("coughing fits then a whoop, vomiting after coughing", {"coughing_fits", "stridor", "vomiting"}),
    ("lips swelling and hives after eating peanuts", {"facial_swelling", "skin_rash", "itching", "allergen_exposure"}),
    ("felt dizzy and then fainted", {"dizziness", "fainting"}),
    ("sudden panic, fear of dying, tingling in my hands", {"anxiety_panic", "tingling_numbness"}),
    ("ghabrahat aur chakkar", {"anxiety_panic", "dizziness"}),
    ("looking pale with very heavy periods", {"pale_skin", "heavy_periods"}),
    ("discoloured patches and small bumps on my skin", {"skin_discolouration", "skin_bumps"}),
    ("excessive thirst, passing large amounts of urine, wounds heal slowly", {"excessive_thirst", "polyuria", "slow_healing"}),
    ("green nasal discharge and facial pain", {"purulent_nasal_discharge", "runny_nose"}),
    ("pain when i take a deep breath", {"pleuritic_pain", "chest_pain"}),
])
def test_v2_matcher_reads_the_new_symptoms(matcher, text, expected):
    assert expected <= matcher.match_text(text).present


@pytest.mark.parametrize("text, absent", [
    ("swollen lymph nodes in my neck", "skin_bumps"),
    ("a lump in my throat when swallowing", "skin_bumps"),
    ("i feel light headed", "headache"),
    ("i feel about to faint", "fainting"),
    ("no wheezing", "wheezing"),
])
def test_v2_matcher_overlap_and_negation(matcher, text, absent):
    assert absent not in matcher.match_text(text).present


# ---------------------------------------------------------------- DDXPlus mapping

def test_convert_handles_pain_swelling_history_and_unknown_codes():
    evidences = ["E_55_@_V_101", "E_54_@_V_183", "E_57_@_V_30", "E_214", "E_79", "E_151", "E_152_@_V_108", "E_56_@_7",
                 "E_999"]
    symptoms, history, unknown = ddxplus.convert(evidences)
    assert {"chest_pain", "chest_pressure", "pain_radiating", "wheezing", "breathlessness", "facial_swelling"} <= symptoms
    assert history == {"hx_smoker"}
    assert unknown == {"E_999"}


def test_heavy_pain_outside_the_chest_is_not_chest_pressure():
    symptoms, _, _ = ddxplus.convert(["E_55_@_V_89", "E_54_@_V_183"])  # heavy pain in the forehead
    assert symptoms == {"headache"}


def test_mapping_targets_exist():
    assert set(ddxplus.DDX_DISEASES.values()) <= set(DISEASE_IDS)
    assert {s for ss in ddxplus.EVIDENCE.values() for s in ss} <= set(SYMPTOM_IDS)
    assert set(ddxplus.PAIN_LOCATION.values()) <= set(SYMPTOM_IDS)
    assert set(ddxplus.HISTORY_CODES.values()) <= set(HISTORY_IDS)
    assert not set(ddxplus.EVIDENCE) & set(ddxplus.HISTORY_CODES)
    assert not (set(ddxplus.EVIDENCE) | set(ddxplus.HISTORY_CODES)) & set(ddxplus.IGNORED)


@needs_ddx
def test_every_code_of_our_conditions_has_a_rule():
    with zipfile.ZipFile(DDX_DIR / "release_test_patients.zip") as z:
        raw = pd.read_csv(z.open(z.namelist()[0]), usecols=["PATHOLOGY", "EVIDENCES"])
    assert set(ddxplus.DDX_DISEASES) <= set(raw["PATHOLOGY"])
    raw = raw[raw["PATHOLOGY"].isin(ddxplus.DDX_DISEASES)]
    codes = Counter(item.partition("_@_")[0] for ev in raw["EVIDENCES"] for item in ast.literal_eval(ev))
    handled = set(ddxplus.EVIDENCE) | set(ddxplus.HISTORY_CODES) | set(ddxplus.IGNORED) | ddxplus.STRUCTURED
    assert set(codes) - handled == set()


@needs_ddx
def test_mapping_document_matches_the_code():
    assert MAPPING_DOC.read_text(encoding="utf-8") == mapping_document(DDX_DIR)


# ---------------------------------------------------------------- Kaggle sources and the checks

def test_itachi_maps_every_symptom_and_gives_each_disease_a_test_case():
    records, _ = kaggle.load_itachi(RAW_DIR)
    splits = Counter((r["label"], r["split"]) for r in records)
    for label in set(kaggle.ITACHI_DISEASES.values()):
        assert splits[(label, "test")] >= 1 and splits[(label, "validate")] >= 1, label
    assert all(pd.isna(r["hx_smoker"]) for r in records)  # history is unknown, not "no"


def _tiny_frame():
    rows = []
    for split in ("train", "validate", "test"):
        for d in DISEASE_IDS:
            row = {s: 0 for s in SYMPTOM_IDS} | {"fever": 1, "cough": 1} | {h: pd.NA for h in HISTORY_IDS}
            rows.append(row | {"label": d, "source": "s2d", "split": split, "row_id": f"{split}:{d}"})
    return pd.DataFrame(rows)


def test_quality_checks_pass_a_clean_frame_and_catch_leaks():
    frame = _tiny_frame()
    assert quality_checks(frame)["thin_test_diseases"]["dengue"] == 1
    leaked = pd.concat([frame, frame.iloc[[0]]], ignore_index=True)
    with pytest.raises(ValueError, match="twice"):
        quality_checks(leaked)
    with pytest.raises(ValueError, match="no cases"):
        quality_checks(frame[~((frame["split"] == "test") & (frame["label"] == "dengue"))])


# ---------------------------------------------------------------- synthetic patients

def test_synthetic_tables_cover_the_kaggle_only_diseases_with_sources():
    from diagnosis_v2.data import synthetic

    kaggle_only = {d["id"] for d in DISEASES if "ddx" not in d["sources"]}
    assert set(synthetic.TABLES) == kaggle_only
    for disease, table in synthetic.TABLES.items():
        assert table["sources"] and set(table["symptoms"]) <= set(SYMPTOM_IDS), disease
        assert all(0 <= p <= 1 for p in table["symptoms"].values()), disease
        p_fever, p_high, p_low = table["fever"]
        assert 0 <= p_fever <= 1 and p_high + p_low <= 1, disease


def test_synthetic_patients_follow_their_table_and_are_training_only():
    from diagnosis_v2.data import synthetic

    records = synthetic.generate(per_disease=400, seed=1)
    frame = pd.DataFrame(records)
    assert set(frame["split"]) == {"train"} and set(frame["source"]) == {"synthetic"}
    assert (frame[SYMPTOM_IDS].sum(axis=1) >= 2).all()
    dengue = frame[frame["label"] == "dengue"]
    assert dengue["fever"].mean() > 0.9 and abs(dengue["headache"].mean() - 0.75) < 0.08
    assert (frame.loc[frame["fever_high"] == 1, "fever"] == 1).all()  # implied symptoms are added
    assert frame.loc[frame["label"] == "chickenpox", "age"].median() < 15
    assert frame.loc[frame["label"] == "diabetes", "fever"].sum() == 0


def test_quality_checks_refuse_synthetic_patients_outside_training():
    frame = _tiny_frame()
    frame.loc[0, "source"] = "synthetic"
    frame.loc[0, "split"] = "train"
    quality_checks(frame)
    frame.loc[frame.index[-1], "source"] = "synthetic"  # a test-split row
    with pytest.raises(ValueError, match="only be used for training"):
        quality_checks(frame)
