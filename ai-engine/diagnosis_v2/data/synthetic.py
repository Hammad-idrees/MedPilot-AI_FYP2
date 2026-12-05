"""Synthetic training patients for the 11 diseases that only the Kaggle data covers.

Why: after removing copies, the Kaggle data has only about 20-30 training cases for each of these diseases (5 in all for
gastroenteritis), against 2,000 per DDXPlus disease. DDXPlus itself is synthetic: its authors wrote how often each
symptom occurs in each disease and sampled patients from that. We do the same for these 11 diseases.

How a patient is made: each symptom is present with its frequency in the disease (independently, given the disease:
a simplification); fever is then graded high / low with the disease's split; a little background noise adds a common
non-specific symptom now and then (real patients mention unrelated complaints); implied symptoms are added (as the
matcher does); a patient with fewer than 2 symptoms is drawn again. Age and sex follow the disease.

Rules that keep the evaluation honest:
  * synthetic patients go into the TRAINING split only; validation and test stay real (Kaggle sentences and rows);
  * each table is compared with the real training cases of its disease (cosine similarity of symptom frequencies).

Frequencies: approximate values read from the cited sources' descriptions (where a source says "most patients",
"common", "in about a third", a number was chosen to match); they are NOT exact figures copied from the sources, and they
have NOT been reviewed by a clinician. They are also the disease-symptom table the Phase 5 knowledge model will use.
"""
from __future__ import annotations

import hashlib

import numpy as np
import pandas as pd

from .vocabulary import HISTORY_IDS, SYMPTOMS, SYMPTOM_IDS

# disease -> sources, fever (P(fever), P(high | fever), P(low | fever)), symptom frequencies, age/sex
TABLES: dict[str, dict] = {
    "dengue": {
        "sources": ["WHO. Dengue: guidelines for diagnosis, treatment, prevention and control, 2009",
                    "StatPearls: Dengue Fever"],
        "fever": (0.98, 0.80, 0.10),
        "symptoms": {"headache": 0.75, "pain_behind_the_eyes": 0.50, "muscle_pain": 0.70, "joint_pain": 0.55,
                     "back_pain": 0.30, "skin_rash": 0.45, "red_spots_over_body": 0.20, "nausea": 0.50, "vomiting": 0.40,
                     "loss_of_appetite": 0.55, "abdominal_pain": 0.30, "fatigue": 0.60, "chills": 0.40, "malaise": 0.40,
                     "diarrhoea": 0.15, "itching": 0.10, "swelled_lymph_nodes": 0.10, "gi_bleeding": 0.05,
                     "cough": 0.10, "throat_irritation": 0.10, "dizziness": 0.10},
        "age": (28, 14, 1, 80), "female": 0.45,
    },
    "malaria": {
        "sources": ["WHO Guidelines for malaria, 2023", "StatPearls: Malaria"],
        "fever": (0.98, 0.75, 0.10),
        "symptoms": {"chills": 0.80, "sweating": 0.65, "headache": 0.75, "muscle_pain": 0.50, "joint_pain": 0.25,
                     "fatigue": 0.55, "malaise": 0.40, "nausea": 0.45, "vomiting": 0.40, "loss_of_appetite": 0.40,
                     "abdominal_pain": 0.20, "diarrhoea": 0.15, "back_pain": 0.20, "cough": 0.15, "yellowish_skin": 0.08,
                     "yellowing_of_eyes": 0.08, "dark_urine": 0.05, "pale_skin": 0.15, "dizziness": 0.10},
        "age": (28, 15, 1, 80), "female": 0.45,
    },
    "typhoid": {
        "sources": ["WHO. Typhoid fact sheet and Background document: the diagnosis, treatment and prevention of typhoid fever",
                    "StatPearls: Typhoid Fever"],
        "fever": (0.98, 0.60, 0.25),
        "symptoms": {"headache": 0.70, "abdominal_pain": 0.50, "loss_of_appetite": 0.60, "fatigue": 0.60, "malaise": 0.60,
                     "constipation": 0.35, "diarrhoea": 0.30, "nausea": 0.35, "vomiting": 0.30, "cough": 0.30,
                     "chills": 0.35, "muscle_pain": 0.35, "toxic_look": 0.20, "red_spots_over_body": 0.15,
                     "sweating": 0.25, "belching_bloating": 0.15, "weight_loss": 0.10, "throat_irritation": 0.10},
        "age": (18, 10, 2, 65), "female": 0.45,
    },
    "viral_hepatitis": {
        "sources": ["WHO fact sheets: Hepatitis A; Hepatitis E", "StatPearls: Hepatitis A; Hepatitis E"],
        "fever": (0.50, 0.15, 0.60),
        "symptoms": {"yellowish_skin": 0.70, "yellowing_of_eyes": 0.75, "dark_urine": 0.70, "fatigue": 0.75,
                     "loss_of_appetite": 0.75, "nausea": 0.65, "vomiting": 0.45, "abdominal_pain": 0.50, "malaise": 0.50,
                     "joint_pain": 0.15, "muscle_pain": 0.20, "itching": 0.20, "diarrhoea": 0.15, "headache": 0.25,
                     "weight_loss": 0.10, "chills": 0.15},
        "age": (20, 12, 2, 70), "female": 0.45,
    },
    "uti": {
        "sources": ["StatPearls: Urinary Tract Infection", "NICE CKS: Urinary tract infection (lower) - women"],
        "fever": (0.25, 0.30, 0.50),
        "symptoms": {"burning_micturition": 0.80, "continuous_feel_of_urine": 0.75, "bladder_discomfort": 0.55,
                     "foul_smell_of_urine": 0.35, "cloudy_urine": 0.40, "blood_in_urine": 0.20, "abdominal_pain": 0.35,
                     "back_pain": 0.15, "chills": 0.10, "nausea": 0.10, "fatigue": 0.20, "malaise": 0.15},
        "age": (35, 15, 15, 85), "female": 0.80,
    },
    "gastroenteritis": {
        "sources": ["WHO. Diarrhoeal disease fact sheet", "StatPearls: Viral Gastroenteritis"],
        "fever": (0.40, 0.20, 0.60),
        "symptoms": {"diarrhoea": 0.95, "vomiting": 0.60, "nausea": 0.65, "abdominal_pain": 0.65, "dehydration": 0.40,
                     "sunken_eyes": 0.15, "loss_of_appetite": 0.50, "fatigue": 0.40, "malaise": 0.30, "headache": 0.20,
                     "muscle_pain": 0.15, "chills": 0.15, "belching_bloating": 0.20, "dizziness": 0.10},
        "age": (20, 18, 1, 85), "female": 0.50,
    },
    "chickenpox": {
        "sources": ["StatPearls: Varicella Zoster (Chickenpox)", "WHO. Varicella and herpes zoster vaccines position paper, 2014"],
        "fever": (0.75, 0.30, 0.60),
        "symptoms": {"skin_rash": 0.98, "itching": 0.85, "red_spots_over_body": 0.60, "skin_bumps": 0.50, "fatigue": 0.55,
                     "malaise": 0.55, "loss_of_appetite": 0.45, "headache": 0.40, "swelled_lymph_nodes": 0.15,
                     "mouth_ulcers": 0.20, "throat_irritation": 0.15, "muscle_pain": 0.15, "cough": 0.10},
        "age": (9, 7, 1, 50), "female": 0.50,
    },
    "peptic_ulcer": {
        "sources": ["StatPearls: Peptic Ulcer Disease", "ACG Clinical Guideline: Treatment of Helicobacter pylori infection, 2017"],
        "fever": (0.0, 0.0, 0.0),
        "symptoms": {"abdominal_pain": 0.85, "indigestion": 0.60, "heartburn": 0.40, "belching_bloating": 0.45,
                     "nausea": 0.45, "vomiting": 0.25, "loss_of_appetite": 0.35, "weight_loss": 0.15, "gi_bleeding": 0.12,
                     "night_symptoms": 0.35, "fatigue": 0.15, "pale_skin": 0.05},
        "age": (45, 14, 18, 85), "female": 0.40,
    },
    "migraine": {
        "sources": ["StatPearls: Migraine Headache", "International Classification of Headache Disorders, 3rd edition (ICHD-3)"],
        "fever": (0.0, 0.0, 0.0),
        "symptoms": {"headache": 0.99, "nausea": 0.65, "vomiting": 0.30, "visual_disturbance": 0.30, "dizziness": 0.30,
                     "fatigue": 0.35, "mood_change": 0.25, "stiff_neck": 0.25, "tingling_numbness": 0.10,
                     "loss_of_appetite": 0.15, "excessive_hunger": 0.10, "sweating": 0.05},
        "age": (32, 11, 12, 65), "female": 0.75,
    },
    "fungal_infection": {
        "sources": ["StatPearls: Tinea Corporis", "StatPearls: Dermatophyte infections"],
        "fever": (0.0, 0.0, 0.0),
        "symptoms": {"itching": 0.90, "skin_rash": 0.85, "skin_discolouration": 0.50, "skin_bumps": 0.40,
                     "red_spots_over_body": 0.20},
        "age": (30, 15, 5, 80), "female": 0.45,
    },
    "diabetes": {
        "sources": ["American Diabetes Association. Standards of Care in Diabetes, 2024 (classic symptoms)",
                    "StatPearls: Diabetes Mellitus"],
        "fever": (0.0, 0.0, 0.0),
        "symptoms": {"polyuria": 0.60, "excessive_thirst": 0.60, "continuous_feel_of_urine": 0.50, "excessive_hunger": 0.35,
                     "weight_loss": 0.35, "fatigue": 0.60, "visual_disturbance": 0.35, "slow_healing": 0.30,
                     "tingling_numbness": 0.30, "itching": 0.20, "dehydration": 0.25, "dizziness": 0.15, "skin_rash": 0.10,
                     "fast_heart_rate": 0.05, "mood_change": 0.10},
        "age": (52, 12, 25, 85), "female": 0.50,
    },
}

PER_DISEASE = 2000
BACKGROUND = ["fatigue", "headache", "malaise", "loss_of_appetite", "nausea", "cough", "throat_irritation", "back_pain"]
BACKGROUND_RATE = 0.02  # each background symptom, per patient
MIN_SYMPTOMS = 2
SIMILARITY_WARN = 0.70
# low similarity explained after checking (the table follows the sources; the real cases are the odd ones)
LOW_SIMILARITY_NOTES = {
    "migraine": "Kaggle's migraine cases have heartburn/indigestion in ~80% and nausea in none; nausea is an ICHD-3 "
                "criterion and reflux is not a migraine feature, so the table keeps the clinical picture.",
    "gastroenteritis": "only 4 real cases to compare with (itachi, one fixed profile); the table follows WHO/StatPearls.",
}

_IMPLIES = {s["id"]: s.get("implies", []) for s in SYMPTOMS}


def _expand(symptoms: set[str]) -> set[str]:
    out, stack = set(), list(symptoms)
    while stack:
        s = stack.pop()
        if s not in out:
            out.add(s)
            stack.extend(_IMPLIES.get(s, []))
    return out


def patient(table: dict, rng: np.random.Generator) -> set[str]:
    while True:
        symptoms = {s for s, p in table["symptoms"].items() if rng.random() < p}
        p_fever, p_high, p_low = table["fever"]
        if rng.random() < p_fever:
            symptoms.add("fever")
            grade = rng.random()
            if grade < p_high:
                symptoms.add("fever_high")
            elif grade < p_high + p_low:
                symptoms.add("fever_low")
        symptoms |= {s for s in BACKGROUND if rng.random() < BACKGROUND_RATE}
        symptoms = _expand(symptoms)
        counted = symptoms - {"fever"} if {"fever_high", "fever_low"} & symptoms else symptoms
        if len(counted) >= MIN_SYMPTOMS:
            return symptoms


def generate(per_disease: int = PER_DISEASE, seed: int = 31) -> list[dict]:
    rng = np.random.default_rng(seed)
    records = []
    for disease, table in TABLES.items():
        mean, sd, low, high = table["age"]
        for i in range(per_disease):
            symptoms = patient(table, rng)
            record = {s: int(s in symptoms) for s in SYMPTOM_IDS}
            record.update({h: pd.NA for h in HISTORY_IDS})
            record.update(label=disease, source="synthetic", split="train",
                          row_id=f"syn:{hashlib.sha1(f'{disease}|{seed}|{i}'.encode()).hexdigest()[:12]}",
                          age=int(np.clip(round(rng.normal(mean, sd)), low, high)),
                          sex="F" if rng.random() < table["female"] else "M", ddx_condition=pd.NA, ddx_evidences=pd.NA)
            records.append(record)
    return records


def similarity_to_real(frame: pd.DataFrame) -> dict[str, float]:
    """Cosine similarity between each disease's synthetic and real (training + validation) symptom frequencies."""
    out = {}
    real = frame[frame["source"].isin(["itachi", "s2d"]) & frame["split"].isin(["train", "validate"])]
    syn = frame[frame["source"] == "synthetic"]
    for disease in TABLES:
        a = real.loc[real["label"] == disease, SYMPTOM_IDS].mean().to_numpy(dtype=float)
        b = syn.loc[syn["label"] == disease, SYMPTOM_IDS].mean().to_numpy(dtype=float)
        out[disease] = round(float(a @ b / (np.linalg.norm(a) * np.linalg.norm(b))), 3)
    return out
