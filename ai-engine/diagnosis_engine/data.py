"""Loads the two public datasets into one table of yes/no symptom columns.

itachi   Kaggle "Disease Symptom Prediction" (dataset.csv): one row per case, a disease and up to 17 symptom names.
         4,920 rows but only 304 distinct ones; each disease is one symptom list with one symptom left out per row.
s2d      Kaggle "Symptom2Disease" (Symptom2Disease.csv): 1,200 patient-style sentences, 50 per disease.
         Converted to symptoms with the same matcher the application uses.

Disease mapping: "hepatitis A" and "Jaundice" become viral_hepatitis (the "Jaundice" profile in both datasets is
the picture of acute hepatitis: yellow skin, dark urine, fever, vomiting). "Hepatitis E" is left out: its profile
is fulminant liver failure (coma, stomach bleeding) and would teach the model that coma is typical.
"""
from __future__ import annotations

import ast
import hashlib
import zipfile
from pathlib import Path

import numpy as np
import pandas as pd

from .matcher import SymptomMatcher, normalise
from .vocabulary import DISEASE_IDS, SYMPTOM_IDS

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "data" / "raw"

ITACHI_DISEASES = {
    "Dengue": "dengue",
    "Malaria": "malaria",
    "Typhoid": "typhoid",
    "Tuberculosis": "tuberculosis",
    "Pneumonia": "pneumonia",
    "hepatitis A": "viral_hepatitis",
    "Jaundice": "viral_hepatitis",
    "Urinary tract infection": "uti",
    "Gastroenteritis": "gastroenteritis",
    "Common Cold": "common_cold",
    "Chicken pox": "chickenpox",
    "Bronchial Asthma": "asthma",
    "GERD": "gerd",
    "Peptic ulcer diseae": "peptic_ulcer",
    "Migraine": "migraine",
    "Allergy": "allergy",
}
S2D_DISEASES = {
    "Dengue": "dengue",
    "Malaria": "malaria",
    "Typhoid": "typhoid",
    "Pneumonia": "pneumonia",
    "Jaundice": "viral_hepatitis",
    "urinary tract infection": "uti",
    "Common Cold": "common_cold",
    "Chicken pox": "chickenpox",
    "Bronchial Asthma": "asthma",
    "gastroesophageal reflux disease": "gerd",
    "peptic ulcer disease": "peptic_ulcer",
    "Migraine": "migraine",
    "allergy": "allergy",
}

# itachi symptom name -> model symptom ids. Every symptom of the mapped diseases must be listed (a test checks).
# An empty list drops a symptom that is not a symptom ("family_history") or is meaningless ("internal_itching").
ITACHI_SYMPTOMS = {
    "high_fever": ["fever", "fever_high"],
    "mild_fever": ["fever", "fever_low"],
    "belly_pain": ["abdominal_pain"],
    "stomach_pain": ["abdominal_pain"],
    "toxic_look_(typhos)": ["toxic_look"],
    "foul_smell_of urine": ["foul_smell_of_urine"],
    "foul_smell_of_urine": ["foul_smell_of_urine"],
    "lethargy": ["fatigue"],
    "mucoid_sputum": ["phlegm"],
    "acidity": ["heartburn"],
    "ulcers_on_tongue": ["mouth_ulcers"],
    "passage_of_gases": ["belching_bloating"],
    "blurred_and_distorted_vision": ["visual_disturbance"],
    "visual_disturbances": ["visual_disturbance"],
    "depression": ["mood_change"],
    "irritability": ["mood_change"],
    "shivering": ["chills"],
    "watering_from_eyes": ["watery_eyes"],
    "family_history": [],
    "internal_itching": [],
}
for _sid in SYMPTOM_IDS:
    ITACHI_SYMPTOMS.setdefault(_sid, [_sid])

MIN_SYMPTOMS = 2  # a sentence that yields fewer symptoms is not a usable case


def _row_id(source: str, key: str) -> str:
    return f"{source}:{hashlib.sha1(key.encode('utf-8')).hexdigest()[:12]}"


def load_itachi(raw_dir: Path = RAW_DIR) -> tuple[pd.DataFrame, dict]:
    raw = pd.read_csv(raw_dir / "dataset.csv")
    raw["Disease"] = raw["Disease"].astype(str).str.strip()
    symptom_cols = [c for c in raw.columns if c.startswith("Symptom")]
    rows, unknown = [], set()
    kept = raw[raw["Disease"].isin(ITACHI_DISEASES)]
    for _, r in kept.iterrows():
        features: set[str] = set()
        for value in r[symptom_cols]:
            if isinstance(value, str) and value.strip():
                name = value.strip()
                if name not in ITACHI_SYMPTOMS:
                    unknown.add(name)
                    continue
                features.update(ITACHI_SYMPTOMS[name])
        rows.append((ITACHI_DISEASES[r["Disease"]], frozenset(features)))
    if unknown:
        raise ValueError(f"itachi symptoms with no mapping: {sorted(unknown)}")
    distinct = sorted(set(rows), key=lambda x: (x[0], sorted(x[1])))
    frame = _to_frame(
        [(label, feats, "itachi", _row_id("itachi", label + "|" + ",".join(sorted(feats)))) for label, feats in distinct]
    )
    stats = {
        "rows_total": int(len(raw)),
        "rows_for_these_diseases": int(len(kept)),
        "distinct_cases_used": int(len(frame)),
        "duplicates_removed": int(len(kept) - len(frame)),
        "per_disease": frame["label"].value_counts().sort_index().to_dict(),
    }
    return frame, stats


def load_s2d(raw_dir: Path = RAW_DIR, matcher: SymptomMatcher | None = None) -> tuple[pd.DataFrame, dict]:
    matcher = matcher or SymptomMatcher()
    raw = pd.read_csv(raw_dir / "Symptom2Disease.csv")
    raw = raw[raw["label"].isin(S2D_DISEASES)].copy()
    raw["position"] = raw.groupby("label").cumcount()  # order within its disease, used for the matcher's dev split
    raw["norm"] = raw["text"].map(normalise)
    duplicates = int(raw.duplicated(["label", "norm"]).sum())
    raw = raw.drop_duplicates(["label", "norm"])
    rows, too_few, symptom_counts, matcher_rows = [], 0, [], []
    for _, r in raw.iterrows():
        result = matcher.match_text(r["text"])
        feats = frozenset(result.present)
        symptom_counts.append(len(feats))
        dev = int(r["position"]) < 20
        matcher_rows.append({"dev": dev, "n": len(feats)})
        if len(feats) < MIN_SYMPTOMS:
            too_few += 1
            continue
        label = S2D_DISEASES[r["label"]]
        rows.append((label, feats, "s2d", _row_id("s2d", r["norm"])))
    frame = _to_frame(rows)
    mr = pd.DataFrame(matcher_rows)

    def coverage(sub: pd.DataFrame) -> dict:
        return {
            "sentences": int(len(sub)),
            "with_at_least_2_symptoms": round(float((sub["n"] >= MIN_SYMPTOMS).mean()), 4),
            "mean_symptoms": round(float(sub["n"].mean()), 2),
        }

    stats = {
        "rows_for_these_diseases": int(len(raw) + duplicates),
        "duplicate_sentences_removed": duplicates,
        "dropped_fewer_than_2_symptoms": too_few,
        "cases_used": int(len(frame)),
        "per_disease": frame["label"].value_counts().sort_index().to_dict(),
        "matcher_coverage": {"development_sentences": coverage(mr[mr["dev"]]), "unseen_sentences": coverage(mr[~mr["dev"]])},
    }
    return frame, stats


def _to_frame(rows: list[tuple[str, frozenset, str, str]]) -> pd.DataFrame:
    data = []
    for label, feats, source, row_id in rows:
        record = {s: int(s in feats) for s in SYMPTOM_IDS}
        record.update(label=label, source=source, row_id=row_id)
        data.append(record)
    frame = pd.DataFrame(data, columns=[*SYMPTOM_IDS, "label", "source", "row_id"])
    unknown = set(frame["label"]) - set(DISEASE_IDS)
    if unknown:
        raise ValueError(f"unknown labels {unknown}")
    return frame


def load_all(raw_dir: Path = RAW_DIR) -> tuple[pd.DataFrame, dict]:
    matcher = SymptomMatcher()
    itachi, itachi_stats = load_itachi(raw_dir)
    s2d, s2d_stats = load_s2d(raw_dir, matcher)
    parts, stats = [itachi, s2d], {"itachi": itachi_stats, "s2d": s2d_stats}
    if (raw_dir / "ddxplus" / DDX_FILE).exists():
        ddx_train, _, ddx_stats = load_ddxplus(raw_dir)
        parts.append(ddx_train)
        stats["ddxplus"] = ddx_stats
    return pd.concat(parts, ignore_index=True), stats


# ---------------------------------------------------------------- DDXPlus

DDX_FILE = "release_test_patients.zip"
DDX_DISEASES = {
    "Influenza": "influenza",
    "Bronchitis": "bronchitis",
    "Viral pharyngitis": "pharyngitis",
    "Acute rhinosinusitis": "sinusitis",
    "URTI": "common_cold",
    "Pneumonia": "pneumonia",
    "Tuberculosis": "tuberculosis",
    "Bronchospasm / acute asthma exacerbation": "asthma",
    "GERD": "gerd",
    "Allergic sinusitis": "allergy",
}
# yes/no evidence code -> model symptoms. History questions (risk factors) and evidence with no symptom here are left out.
DDX_EVIDENCE = {
    "E_91": ["fever"], "E_94": ["chills"], "E_50": ["sweating"], "E_201": ["cough"], "E_77": ["phlegm"], "E_45": ["blood_in_sputum"],
    "E_66": ["breathlessness"], "E_64": ["breathlessness"], "E_214": ["breathlessness"], "E_112": ["breathlessness"],
    "E_97": ["throat_irritation"], "E_169": ["throat_irritation"], "E_181": ["runny_nose", "congestion"], "E_182": ["congestion"],
    "E_103": ["loss_of_smell"], "E_144": ["muscle_pain"], "E_88": ["fatigue"], "E_89": ["fatigue"], "E_175": ["fatigue", "malaise"],
    "E_32": ["loss_of_appetite"], "E_161": ["loss_of_appetite"], "E_174": ["loss_of_appetite"], "E_162": ["weight_loss"],
    "E_148": ["nausea"], "E_211": ["vomiting"], "E_51": ["diarrhoea"], "E_140": ["gi_bleeding"], "E_210": ["gi_bleeding"],
    "E_9": ["swelled_lymph_nodes"], "E_74": ["redness_of_eyes"], "E_127": ["watery_eyes"], "E_170": ["watery_eyes"],
    "E_155": ["fast_heart_rate"], "E_30": ["belching_bloating"], "E_65": ["difficulty_swallowing"], "E_206": ["mouth_ulcers"],
    "E_173": ["heartburn"], "E_217": ["heartburn"], "E_215": ["indigestion"], "E_212": ["hoarse_voice"], "E_114": ["mood_change"],
    "E_192": ["stiff_neck"], "E_52": ["visual_disturbance"],
}
# pain location (E_55, "Do you feel pain somewhere?") -> model symptom
DDX_PAIN = {
    "V_148": "throat_irritation", "V_20": "throat_irritation", "V_21": "throat_irritation",  # pharynx, tonsils
    "V_89": "sinus_pressure", "V_108": "sinus_pressure", "V_109": "sinus_pressure", "V_122": "sinus_pressure",  # forehead, cheeks, nose
    "V_62": "headache", "V_25": "headache", "V_124": "headache", "V_166": "headache", "V_167": "headache",  # top/back of head, temples
    "V_101": "chest_pain", "V_29": "chest_pain", "V_55": "chest_pain", "V_56": "chest_pain", "V_159": "chest_pain", "V_160": "chest_pain",
    "V_170": "chest_pain", "V_171": "chest_pain",
    "V_197": "abdominal_pain", "V_103": "abdominal_pain", "V_104": "abdominal_pain",  # epigastric, hypochondria
    "V_40": "back_pain", "V_84": "back_pain", "V_85": "back_pain",  # lumbar spine, flanks
}
DDX_PER_DISEASE = 600  # patients sampled per disease: 400 for training, 200 held out as an independent test
DDX_TRAIN_SHARE = 2 / 3


def _ddx_symptoms(evidences: str) -> frozenset:
    feats: set[str] = set()
    for item in ast.literal_eval(evidences):
        code, _, value = item.partition("_@_")
        if code in DDX_EVIDENCE:
            feats.update(DDX_EVIDENCE[code])
        elif code == "E_55" and value in DDX_PAIN:
            feats.add(DDX_PAIN[value])
    return frozenset(feats)


def load_ddxplus(raw_dir: Path = RAW_DIR, seed: int = 7) -> tuple[pd.DataFrame, pd.DataFrame, dict]:
    """DDXPlus (Fansi Tchango et al., NeurIPS 2022, CC BY 4.0): synthetic patients generated from a medical knowledge base.

    From its test split, up to DDX_PER_DISEASE patients per mapped disease are sampled; two thirds are used for training and
    one third is held out (never trained on) as an independent test. Returns (train, held_out, stats).
    """
    with zipfile.ZipFile(raw_dir / "ddxplus" / DDX_FILE) as z:
        raw = pd.read_csv(z.open(z.namelist()[0]), usecols=["PATHOLOGY", "EVIDENCES"])
    raw = raw[raw["PATHOLOGY"].isin(DDX_DISEASES)]
    rng = np.random.default_rng(seed)
    train_rows, test_rows, too_few = [], [], 0
    for pathology, rows in raw.groupby("PATHOLOGY"):
        picked = rows.iloc[rng.permutation(len(rows))[:DDX_PER_DISEASE]]
        cut = int(len(picked) * DDX_TRAIN_SHARE)
        label = DDX_DISEASES[pathology]
        for i, (_, r) in enumerate(picked.iterrows()):
            feats = _ddx_symptoms(r["EVIDENCES"])
            if len(feats - {"fever"} if {"fever_high", "fever_low"} & feats else feats) < MIN_SYMPTOMS:
                too_few += 1
                continue
            row = (label, feats, "ddx", _row_id("ddx", f"{pathology}|{r.name}"))
            (train_rows if i < cut else test_rows).append(row)
    train, test = _to_frame(train_rows), _to_frame(test_rows)
    stats = {
        "patients_in_split": int(len(raw)),
        "train_cases": int(len(train)),
        "held_out_cases": int(len(test)),
        "dropped_fewer_than_2_symptoms": too_few,
        "per_disease_train": train["label"].value_counts().sort_index().to_dict(),
        "per_disease_held_out": test["label"].value_counts().sort_index().to_dict(),
        "mean_symptoms": round(float(train[SYMPTOM_IDS].sum(axis=1).mean()), 2),
    }
    return train, test, stats
