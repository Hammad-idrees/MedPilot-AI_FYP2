"""DDXPlus -> Diagnosis 2.0 columns.

DDXPlus (Fansi Tchango et al., NeurIPS 2022, CC BY 4.0, figshare 10.6084/m9.figshare.20043374) has 1.3 million
synthetic patients over 49 conditions, each described by "evidence" codes (E_91 = fever) in three official splits.

Every code that occurs in the 20 DDXPlus conditions we use is handled explicitly: mapped to symptoms (EVIDENCE, the
pain rules), mapped to a history item (HISTORY_CODES), or ignored with a written reason (IGNORED). A code that is in
none of them stops the build, so nothing is dropped silently.

Pain is asked as several questions: where (E_55), where it spreads (E_57) and what it is like (E_54). Location becomes
the matching symptom (chest -> chest_pain, ear -> ear_pain), spreading to the arm/shoulder/jaw/back becomes
pain_radiating, and a heavy pain in the chest becomes chest_pressure.
"""
from __future__ import annotations

import ast
import zipfile
from pathlib import Path

import numpy as np
import pandas as pd

from .vocabulary import HISTORY_IDS, SYMPTOMS, SYMPTOM_IDS

# ---------------------------------------------------------------- conditions

# DDXPlus condition (English name in the patient files) -> our disease id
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
    "Anemia": "anaemia",
    # unstable angina is part of acute coronary syndrome and needs the same emergency action as a heart attack
    "Possible NSTEMI / STEMI": "heart_attack",
    "Unstable angina": "heart_attack",
    "Stable angina": "stable_angina",
    "Acute COPD exacerbation / infection": "copd",
    "Acute otitis media": "otitis_media",
    "Whooping cough": "whooping_cough",
    "Acute laryngitis": "laryngitis",
    "Panic attack": "panic_attack",
    "Anaphylaxis": "anaphylaxis",
}

# ---------------------------------------------------------------- yes/no symptom codes

EVIDENCE: dict[str, list[str]] = {
    "E_13": ["worsening_exertional_pain"],  # symptoms worse over 2 weeks with less and less effort
    "E_14": ["chest_pain_at_rest"],
    "E_16": ["anxiety_panic"],  # "Do you feel anxious?" (flagged as history in DDXPlus, but it is the present state)
    "E_42": ["allergen_exposure"],
    "E_45": ["blood_in_sputum"],
    "E_50": ["sweating"],
    "E_51": ["diarrhoea"],
    "E_66": ["breathlessness"],
    "E_75": ["choking_feeling"],
    "E_76": ["dizziness"],
    "E_77": ["phlegm"],
    "E_82": ["dizziness"],
    "E_88": ["fatigue"],
    "E_89": ["fatigue"],
    "E_91": ["fever"],
    "E_94": ["chills"],
    "E_97": ["throat_irritation"],
    "E_103": ["loss_of_smell"],
    "E_111": ["anxiety_panic"],  # fear of dying
    "E_112": ["stridor"],  # noisy breathing in after coughing spells (the whoop)
    "E_114": ["mood_change"],
    "E_140": ["gi_bleeding"],
    "E_144": ["muscle_pain"],
    "E_145": ["heavy_periods"],
    "E_148": ["nausea"],
    "E_154": ["pale_skin"],
    "E_155": ["fast_heart_rate"],
    "E_157": ["tingling_numbness"],
    "E_159": ["fainting"],
    "E_161": ["loss_of_appetite"],
    "E_162": ["weight_loss"],
    "E_166": ["coughing_fits", "vomiting"],  # vomiting after coughing
    "E_169": ["throat_irritation"],  # itchy nose or throat (the matcher reads "itchy throat" as a sore throat too)
    "E_170": ["watery_eyes"],
    "E_171": ["feeling_detached"],
    "E_173": ["heartburn"],
    "E_175": ["fatigue", "malaise"],
    "E_177": ["tingling_numbness"],
    "E_179": ["gi_bleeding"],  # bright red blood in stool
    "E_181": ["runny_nose", "congestion"],
    "E_182": ["purulent_nasal_discharge"],
    "E_194": ["stridor"],
    "E_201": ["cough"],
    "E_203": ["coughing_fits"],
    "E_210": ["gi_bleeding"],
    "E_212": ["hoarse_voice"],
    "E_214": ["wheezing"],
    "E_215": ["indigestion"],
    "E_217": ["heartburn"],  # worse lying down, better sitting up
    "E_218": ["worse_on_exertion"],
    "E_219": ["night_symptoms"],
    "E_220": ["pleuritic_pain"],
    # used by v1; not seen in our 20 conditions, kept so the mapping stays a superset of v1's
    "E_9": ["swelled_lymph_nodes"], "E_30": ["belching_bloating"], "E_32": ["loss_of_appetite"], "E_52": ["visual_disturbance"],
    "E_64": ["breathlessness"], "E_65": ["difficulty_swallowing"], "E_74": ["redness_of_eyes"], "E_127": ["watery_eyes"],
    "E_174": ["loss_of_appetite"], "E_192": ["stiff_neck"], "E_206": ["mouth_ulcers"], "E_211": ["vomiting"],
}

# ---------------------------------------------------------------- history codes

HISTORY_CODES: dict[str, str] = {
    "E_1": "hx_recent_ear_infection", "E_2": "hx_hiv", "E_7": "hx_poor_diet", "E_12": "hx_food_allergy",
    "E_24": "hx_anaemia", "E_26": "hx_family_anaemia", "E_29": "hx_family_psychiatric",
    "E_31": "hx_copd", "E_72": "hx_copd", "E_123": "hx_copd",
    "E_40": "hx_pertussis_contact", "E_41": "hx_sick_contact", "E_44": "hx_steroids",
    "E_46": "hx_asthma", "E_101": "hx_asthma", "E_124": "hx_asthma",
    "E_48": "hx_crowding", "E_49": "hx_crowding", "E_61": "hx_iv_drugs", "E_69": "hx_diabetes", "E_70": "hx_obesity",
    "E_71": "hx_high_cholesterol", "E_78": "hx_alcohol", "E_79": "hx_smoker", "E_80": "hx_depression", "E_81": "hx_anxiety",
    "E_86": "hx_family_atopy", "E_87": "hx_family_atopy", "E_95": "hx_parkinsons", "E_98": "hx_hiatal_hernia",
    "E_99": "hx_migraine", "E_104": "hx_hypertension", "E_105": "hx_heart_disease", "E_106": "hx_heart_failure",
    "E_107": "hx_stroke", "E_108": "hx_vascular_disease", "E_113": "hx_kidney_disease", "E_116": "hx_recent_cold",
    "E_118": "hx_pneumonia", "E_119": "hx_sinus_disease", "E_120": "hx_sinus_disease", "E_121": "hx_sinus_disease",
    "E_125": "hx_gerd", "E_138": "hx_fibromyalgia", "E_143": "hx_exercise", "E_146": "hx_anticoagulant",
    "E_167": "hx_pregnant", "E_185": "hx_head_trauma", "E_191": "hx_former_smoker", "E_196": "hx_recent_surgery",
    "E_198": "hx_occupational_exposure", "E_199": "hx_occupational_exposure", "E_200": "hx_occupational_exposure",
    "E_207": "hx_urban", "E_208": "hx_underweight", "E_222": "hx_secondhand_smoke", "E_225": "hx_family_heart_disease",
    "E_226": "hx_atopy", "E_227": "hx_immunosuppressed",
}

# ---------------------------------------------------------------- pain

PAIN_WHERE = "E_55"
PAIN_SPREADS = "E_57"
PAIN_CHARACTER = "E_54"
PAIN_HEAVY = "V_183"
SWELLING, SWELLING_WHERE = "E_151", "E_152"

CHEST = {"V_101", "V_29", "V_55", "V_56", "V_159", "V_160", "V_170", "V_171"}
PAIN_LOCATION: dict[str, str] = {
    **{v: "chest_pain" for v in CHEST},  # upper/lower chest, sides, breasts, back of the chest wall
    **{v: "throat_irritation" for v in ("V_148", "V_20", "V_21", "V_33", "V_174", "V_137", "V_163")},  # pharynx, tonsils, larynx, trachea, palate, under the jaw
    **{v: "sinus_pressure" for v in ("V_108", "V_109", "V_122", "V_32")},  # cheeks, nose, mouth (upper teeth)
    **{v: "headache" for v in ("V_89", "V_62", "V_25", "V_124", "V_166", "V_167")},  # forehead, top/back of head, temples
    **{v: "pain_behind_the_eyes" for v in ("V_125", "V_126")},
    **{v: "ear_pain" for v in ("V_129", "V_130")},
    **{v: "abdominal_pain" for v in ("V_197", "V_103", "V_104", "V_187", "V_87", "V_88", "V_153", "V_84", "V_85")},
    **{v: "back_pain" for v in ("V_39", "V_127", "V_128", "V_40")},  # thoracic/lumbar spine, shoulder blades
    **{v: "pain_radiating" for v in ("V_30", "V_31", "V_177", "V_178", "V_194", "V_195")},  # arms, shoulders
    **{v: "muscle_pain" for v in ("V_26", "V_53", "V_54")},  # neck aches (influenza)
}
# spreading to arm, shoulder, jaw, neck or back (the cardiac pattern); spreading within the head or chest adds nothing
RADIATING = {"V_194", "V_195", "V_30", "V_31", "V_177", "V_178", "V_163", "V_33", "V_174", "V_39"}
FACE = {"V_108", "V_109", "V_122", "V_89"}

IGNORED: dict[str, str] = {
    "E_53": "'pain related to the consultation': the location question E_55 carries the information",
    "E_56": "pain intensity 0-10: no free-text equivalent; kept in the raw evidence column",
    "E_58": "how precisely the pain is located: no free-text equivalent; kept in the raw evidence column",
    "E_59": "how fast the pain appeared 0-10: no free-text equivalent; kept in the raw evidence column",
    **{c: "skin-lesion questions: DDXPlus gives a rash to 99% of its pneumonia and 87% of its influenza patients, which "
          "is not clinically realistic and would teach that rash points to pneumonia; kept in the raw evidence column"
       for c in ("E_129", "E_130", "E_131", "E_132", "E_133", "E_134", "E_135", "E_136")},
    "E_204": "travel abroad in the last 4 weeks: regions are relative to Canada, not to Pakistan",
    "E_209": "'vaccinations up to date': 91% of DDXPlus whooping-cough patients answer yes, so the meaning is unreliable",
}
STRUCTURED = {PAIN_WHERE, PAIN_SPREADS, PAIN_CHARACTER, SWELLING, SWELLING_WHERE}

_IMPLIES = {s["id"]: s.get("implies", []) for s in SYMPTOMS}


def _expand(symptoms: set[str]) -> set[str]:
    """Same closure as the matcher: wheezing is also breathlessness, chest_pressure is also chest_pain."""
    out, stack = set(), list(symptoms)
    while stack:
        s = stack.pop()
        if s not in out:
            out.add(s)
            stack.extend(_IMPLIES.get(s, []))
    return out


def convert(evidences: str | list[str]) -> tuple[frozenset, frozenset, set[str]]:
    """One patient's evidence list -> (symptoms, history items, codes with no rule)."""
    items = ast.literal_eval(evidences) if isinstance(evidences, str) else evidences
    values: dict[str, set[str]] = {}
    for item in items:
        code, _, value = item.partition("_@_")
        values.setdefault(code, set()).add(value)
    symptoms: set[str] = set()
    history: set[str] = set()
    unknown: set[str] = set()
    for code, vals in values.items():
        if code in EVIDENCE:
            symptoms.update(EVIDENCE[code])
        elif code in HISTORY_CODES:
            history.add(HISTORY_CODES[code])
        elif code not in IGNORED and code not in STRUCTURED:
            unknown.add(code)
    where = values.get(PAIN_WHERE, set())
    symptoms.update(PAIN_LOCATION[v] for v in where if v in PAIN_LOCATION)
    if values.get(PAIN_SPREADS, set()) & RADIATING:
        symptoms.add("pain_radiating")
    if PAIN_HEAVY in values.get(PAIN_CHARACTER, set()) and where & CHEST:
        symptoms.add("chest_pressure")
    if SWELLING in values and values.get(SWELLING_WHERE, set()) & FACE:
        symptoms.add("facial_swelling")
    return frozenset(_expand(symptoms)), frozenset(history), unknown


# ---------------------------------------------------------------- sampling the official splits

SPLIT_FILES = {"train": "release_train_patients.zip", "validate": "release_validate_patients.zip",
               "test": "release_test_patients.zip"}


def _read(path: Path, **kwargs) -> pd.DataFrame | pd.io.parsers.TextFileReader:
    z = zipfile.ZipFile(path)
    return pd.read_csv(z.open(z.namelist()[0]), **kwargs)


def sample_split(ddx_dir: Path, split: str, per_disease: int, seed: int) -> tuple[pd.DataFrame, dict]:
    """Up to `per_disease` patients per disease from one official split (a disease with two DDXPlus conditions gets
    half from each). Two passes keep memory low: the condition column first, then only the chosen rows."""
    path = ddx_dir / SPLIT_FILES[split]
    pathology = _read(path, usecols=["PATHOLOGY"])["PATHOLOGY"]
    rng = np.random.default_rng(seed)
    sources: dict[str, list[str]] = {}
    for name, disease in DDX_DISEASES.items():
        sources.setdefault(disease, []).append(name)
    chosen: set[int] = set()
    for disease, names in sources.items():
        quota = per_disease // len(names)
        for name in names:
            idx = np.flatnonzero(pathology.to_numpy() == name)
            chosen.update(int(i) for i in rng.permutation(idx)[:quota])
    rows, offset = [], 0
    for chunk in _read(path, usecols=["AGE", "SEX", "PATHOLOGY", "EVIDENCES"], chunksize=200_000):
        keep = [i for i in range(offset, offset + len(chunk)) if i in chosen]
        rows.append(chunk.loc[keep])
        offset += len(chunk)
    picked = pd.concat(rows)
    stats = {"patients_in_split": int(len(pathology)),
             "patients_of_these_conditions": int(pathology.isin(DDX_DISEASES).sum()),
             "sampled": int(len(picked))}
    return picked, stats


def to_records(picked: pd.DataFrame, split: str, min_symptoms: int) -> tuple[list[dict], dict]:
    """Sampled DDXPlus rows -> column records. Rows with fewer than `min_symptoms` symptoms are dropped (as in v1)."""
    records, too_few, unknown = [], 0, set()
    for index, r in picked.iterrows():
        symptoms, history, missing = convert(r["EVIDENCES"])
        unknown |= missing
        counted = symptoms - {"fever"} if {"fever_high", "fever_low"} & symptoms else symptoms
        if len(counted) < min_symptoms:
            too_few += 1
            continue
        record = {s: int(s in symptoms) for s in SYMPTOM_IDS}
        record.update({h: int(h in history) for h in HISTORY_IDS})
        record.update(label=DDX_DISEASES[r["PATHOLOGY"]], source="ddx", split=split, row_id=f"ddx:{split}:{index}",
                      age=int(r["AGE"]), sex=str(r["SEX"]), ddx_condition=r["PATHOLOGY"], ddx_evidences=r["EVIDENCES"])
        records.append(record)
    if unknown:
        raise ValueError(f"DDXPlus codes with no rule (add to EVIDENCE, HISTORY_CODES or IGNORED): {sorted(unknown)}")
    return records, {"dropped_fewer_than_min_symptoms": too_few}
