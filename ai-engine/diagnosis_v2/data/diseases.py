"""The 30 diseases of Diagnosis 2.0, chosen for Pakistan and South Asia.

The 19 of v1 are kept. Eleven are added: nine from DDXPlus and two from the Kaggle datasets. Rare or non-regional
DDXPlus conditions (Ebola, Chagas, Boerhaave, sarcoidosis, ...) are left out.

urgency is how fast a patient with this disease must be seen when it is suspected:
  routine    primary care, days
  urgent     same day
  emergency  now (call an ambulance / go to the emergency department)
The red flags are short pointers for the report; the full clinical content (tests, treatment) lives in the backend
(backend/data/diseaseKnowledge.js) and is extended for the new diseases in Phase 8. Not reviewed by a clinician.
"""
from __future__ import annotations

DISEASES: list[dict] = [
    # ---- kept from v1 ------------------------------------------------------------------------------------------
    {"id": "dengue", "label": "Dengue fever", "group": "infection", "urgency": "urgent",
     "sources": ["itachi", "s2d"], "red_flags": ["abdominal pain, persistent vomiting, bleeding, lethargy: admit"]},
    {"id": "malaria", "label": "Malaria", "group": "infection", "urgency": "urgent",
     "sources": ["itachi", "s2d"], "red_flags": ["confusion, convulsions, jaundice, breathing difficulty: severe malaria"]},
    {"id": "typhoid", "label": "Typhoid (enteric fever)", "group": "infection", "urgency": "urgent",
     "sources": ["itachi", "s2d"], "red_flags": ["severe abdominal pain or GI bleeding: perforation risk"]},
    {"id": "tuberculosis", "label": "Pulmonary tuberculosis", "group": "respiratory", "urgency": "urgent",
     "sources": ["itachi", "ddx"], "red_flags": ["massive haemoptysis"]},
    {"id": "pneumonia", "label": "Pneumonia", "group": "respiratory", "urgency": "urgent",
     "sources": ["itachi", "s2d", "ddx"], "red_flags": ["SpO2 under 92%, confusion, respiratory rate 30 or more"]},
    {"id": "viral_hepatitis", "label": "Acute viral hepatitis", "group": "gastro-liver", "urgency": "urgent",
     "sources": ["itachi", "s2d"], "red_flags": ["confusion or drowsiness, bleeding: liver failure"]},
    {"id": "uti", "label": "Urinary tract infection", "group": "urinary", "urgency": "routine",
     "sources": ["itachi", "s2d"], "red_flags": ["fever with flank pain or vomiting: kidney infection"]},
    {"id": "gastroenteritis", "label": "Acute gastroenteritis", "group": "gastro-liver", "urgency": "routine",
     "sources": ["itachi"], "red_flags": ["signs of dehydration in a child, blood in stool"]},
    {"id": "common_cold", "label": "Common cold / viral upper respiratory infection", "group": "respiratory",
     "urgency": "routine", "sources": ["itachi", "s2d", "ddx"], "red_flags": []},
    {"id": "chickenpox", "label": "Chickenpox (varicella)", "group": "infection", "urgency": "routine",
     "sources": ["itachi", "s2d"], "red_flags": ["breathlessness or confusion; newborn, pregnant or immunosuppressed"]},
    {"id": "asthma", "label": "Bronchial asthma", "group": "respiratory", "urgency": "urgent",
     "sources": ["itachi", "s2d", "ddx"], "red_flags": ["cannot complete sentences, silent chest, SpO2 under 92%"]},
    {"id": "gerd", "label": "Gastro-oesophageal reflux disease (GERD)", "group": "gastro-liver", "urgency": "routine",
     "sources": ["itachi", "s2d", "ddx"], "red_flags": ["difficulty swallowing, weight loss, vomiting blood"]},
    {"id": "peptic_ulcer", "label": "Peptic ulcer disease", "group": "gastro-liver", "urgency": "routine",
     "sources": ["itachi", "s2d"], "red_flags": ["black stools or vomiting blood: GI bleed"]},
    {"id": "migraine", "label": "Migraine", "group": "neurological", "urgency": "routine",
     "sources": ["itachi", "s2d"], "red_flags": ["sudden worst-ever headache, fever with stiff neck, weakness"]},
    {"id": "allergy", "label": "Allergic rhinitis / allergy", "group": "allergy", "urgency": "routine",
     "sources": ["itachi", "s2d", "ddx"], "red_flags": []},
    {"id": "influenza", "label": "Influenza", "group": "respiratory", "urgency": "routine",
     "sources": ["ddx"], "red_flags": ["breathlessness, chest pain, confusion"]},
    {"id": "bronchitis", "label": "Acute bronchitis", "group": "respiratory", "urgency": "routine",
     "sources": ["ddx"], "red_flags": []},
    {"id": "pharyngitis", "label": "Viral pharyngitis (sore throat)", "group": "ent", "urgency": "routine",
     "sources": ["ddx"], "red_flags": ["drooling or cannot swallow saliva"]},
    {"id": "sinusitis", "label": "Acute sinusitis", "group": "ent", "urgency": "routine",
     "sources": ["ddx"], "red_flags": ["swelling around the eye, double vision"]},
    # ---- new in Diagnosis 2.0 (DDXPlus) -------------------------------------------------------------------------
    {"id": "anaemia", "label": "Anaemia", "group": "blood", "urgency": "routine",
     "sources": ["ddx"], "red_flags": ["breathless at rest, chest pain, black stools"]},
    {"id": "heart_attack", "label": "Acute coronary syndrome (heart attack / unstable angina)", "group": "cardiac",
     "urgency": "emergency", "sources": ["ddx"], "red_flags": ["chest pain at rest: ECG within 10 minutes"]},
    {"id": "stable_angina", "label": "Stable angina", "group": "cardiac", "urgency": "urgent",
     "sources": ["ddx"], "red_flags": ["pain at rest or with less and less effort: treat as heart attack"]},
    {"id": "copd", "label": "COPD exacerbation", "group": "respiratory", "urgency": "urgent",
     "sources": ["ddx"], "red_flags": ["confusion, blue lips, SpO2 under 88%"]},
    {"id": "otitis_media", "label": "Middle ear infection (otitis media)", "group": "ent", "urgency": "routine",
     "sources": ["ddx"], "red_flags": ["swelling behind the ear, stiff neck"]},
    {"id": "whooping_cough", "label": "Whooping cough (pertussis)", "group": "infection", "urgency": "urgent",
     "sources": ["ddx"], "red_flags": ["infant: pauses in breathing, turning blue"]},
    {"id": "laryngitis", "label": "Acute laryngitis", "group": "ent", "urgency": "routine",
     "sources": ["ddx"], "red_flags": ["noisy breathing in (stridor)"]},
    {"id": "panic_attack", "label": "Panic attack", "group": "mental-health", "urgency": "routine",
     "sources": ["ddx"], "red_flags": ["first episode with chest pain: exclude a heart attack first"]},
    {"id": "anaphylaxis", "label": "Anaphylaxis", "group": "allergy", "urgency": "emergency",
     "sources": ["ddx"], "red_flags": ["adrenaline (epinephrine) IM now"]},
    # ---- new in Diagnosis 2.0 (Kaggle) --------------------------------------------------------------------------
    {"id": "fungal_infection", "label": "Fungal skin infection", "group": "skin", "urgency": "routine",
     "sources": ["itachi", "s2d"], "red_flags": []},
    {"id": "diabetes", "label": "Diabetes mellitus", "group": "endocrine", "urgency": "routine",
     "sources": ["itachi", "s2d"], "red_flags": ["vomiting, drowsiness, deep breathing: diabetic ketoacidosis"]},
]
DISEASE_IDS = [d["id"] for d in DISEASES]
DISEASE_LABELS = {d["id"]: d["label"] for d in DISEASES}
URGENCY = {d["id"]: d["urgency"] for d in DISEASES}
