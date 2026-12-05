"""The symptoms Diagnosis 2.0 understands, and the patient-history items it records.

SYMPTOMS is v1's list (diagnosis_engine/vocabulary.py) with a few edits plus the symptoms the eleven new diseases need.
Patterns follow v1's rules: written for normalised text, English and common Roman Urdu. For the two new
Symptom2Disease diseases (fungal infection, diabetes) only the first 20 sentences of each were read while writing them,
like v1, so the matcher can still be measured on sentences it was not tuned on.

HISTORY items are risk factors and background (smoking, known asthma, diabetes, pregnancy ...). They come only from
DDXPlus; for the Kaggle cases they are unknown (stored as missing, not as "no").
"""
from __future__ import annotations

import copy

from diagnosis_engine.vocabulary import EXTRA_WORDS as V1_EXTRA_WORDS
from diagnosis_engine.vocabulary import SUPPRESSES as V1_SUPPRESSES
from diagnosis_engine.vocabulary import SYMPTOMS as V1_SYMPTOMS
from diagnosis_engine.vocabulary import gap

# ---------------------------------------------------------------- edits to v1 symptoms

_EDITS: dict[str, dict] = {
    # wheeze becomes its own symptom (it separates asthma/COPD from other breathlessness)
    "breathlessness": {"drop": [r"wheez\w*"]},
    # thirst becomes its own symptom (diabetes); a dry mouth stays dehydration
    "dehydration": {"drop": [r"(?:very|excessively) thirsty", r"excessive thirst"]},
    "skin_rash": {"add": [r"hives", r"urticaria", r"wheals?", r"pitti", r"chhapaki"]},
    "itching": {"add": [r"hives", r"urticaria"]},
    "excessive_hunger": {"add": [r"(?:increased|more|extreme) (?:hunger|appetite)", r"(?:more|very) hungry",
                                 r"appetite" + gap(4) + r"(?:grown|increased|more)", r"bh?ook (?:zyada|bohat)"]},
    "gi_bleeding": {"label": "Blood in stool, black stools or vomiting blood",
                    "add": [r"(?:bright )?red blood (?:in|on|with) (?:my )?(?:stool|stools|poo)", r"blood clots in (?:my )?stool"]},
    "fatigue": {"add": [r"woozy"]},
}

# ---------------------------------------------------------------- new symptoms

NEW_SYMPTOMS: list[dict] = [
    # ---- ear, nose, throat
    {"id": "ear_pain", "label": "Ear pain", "patterns": [
        r"ear ?aches?", r"ears?" + gap(3) + r"(?:pain\w*|hurt\w*|ache\w*|sore)", r"(?:pain|ache) in (?:my |the )?ears?",
        r"otalgia", r"kaa?n (?:mein |me )?dard"]},
    {"id": "purulent_nasal_discharge", "label": "Green or yellow nasal discharge", "implies": ["runny_nose"], "patterns": [
        r"(?:green\w*|yellow\w*|thick|colou?red|pus) (?:nasal discharge|snot|discharge from (?:my )?nose)",
        r"(?:nasal|nose) (?:discharge|mucus)" + gap(3) + r"(?:green\w*|yellow\w*|thick)",
        r"(?:green\w*|yellow\w*) (?:mucus|discharge) (?:from|out of) (?:my )?nose"]},
    {"id": "stridor", "label": "Noisy / high-pitched breathing in (stridor, whoop)", "patterns": [
        r"stridor", r"whoop\w*", r"high pitched (?:sound|noise|whistle|breath\w*)", r"noisy breath\w*",
        r"(?:sound|noise|whistl\w*) when (?:i )?breath\w* in"]},
    # ---- airways and cough
    {"id": "wheezing", "label": "Wheezing", "implies": ["breathlessness"], "patterns": [
        r"wheez\w*", r"whistl\w*" + gap(2) + r"(?:when|while) (?:i )?breath\w*", r"(?:sa?a?ns (?:mein|me) )?seeti"]},
    {"id": "coughing_fits", "label": "Coughing fits", "patterns": [
        r"cough\w* (?:fits?|spells?|bouts?|attacks?)", r"(?:fits?|spells?|bouts?|attacks?) of cough\w*",
        r"(?:violent|uncontrollable|non stop|nonstop|severe|intense) cough\w*", r"vomit\w* after cough\w*",
        r"kh?aa?n?si ka daura"]},
    {"id": "night_symptoms", "label": "Worse at night", "patterns": [
        r"(?:worse|worsens|worst|more|bad) (?:at|during the|in the) night", r"(?:wakes?|waking|woke) me (?:up )?(?:at night)?",
        r"keeps? me (?:up|awake) at night", r"raat ko (?:zyada|barh)\w*"]},
    {"id": "choking_feeling", "label": "Choking or suffocating feeling", "patterns": [
        r"chok\w*", r"suffocat\w*", r"smother\w*", r"dam gh?ut\w*", r"gala band"]},
    # ---- chest and heart
    {"id": "chest_pressure", "label": "Heavy, crushing or squeezing chest pain", "implies": ["chest_pain"], "patterns": [
        r"(?:crushing|heavy|squeez\w*|pressing|pressure|tight\w*|heaviness) (?:pain |feeling )?(?:in|on|across) (?:my |the )?chest",
        r"chest" + gap(2) + r"(?:heaviness|pressure|tightness|squeez\w*|crush\w*)", r"elephant (?:on|sitting on) (?:my )?chest",
        r"seen?e (?:pe|par) (?:bojh|wazan)"]},
    {"id": "pain_radiating", "label": "Pain in or spreading to the arm, shoulder, jaw or back", "patterns": [
        r"(?:pain\w*|ache\w*|it)" + gap(4) + r"(?:spread\w*|radiat\w*|goes|going|moving|mov\w*|shoot\w*|travel\w*) "
        r"(?:to|into|down|up) (?:my |the )?(?:left |right )?(?:arm|shoulder|jaw|neck|back)",
        r"(?:spread\w*|radiat\w*|shoot\w*) (?:to|into|down|up) (?:my |the )?(?:left |right )?(?:arm|shoulder|jaw|neck|back)",
        r"(?:left |right )?(?:arm|jaw|shoulder) (?:pain|ache)", r"pain in (?:my )?(?:left |right )?(?:arm|jaw|shoulder)", r"radiat\w*"]},
    {"id": "chest_pain_at_rest", "label": "Chest pain even at rest", "implies": ["chest_pain"], "patterns": [
        r"(?:chest )?pain\w*" + gap(2) + r"(?:even )?(?:at|while|when) (?:rest|resting)", r"pain (?:even )?(?:when|while) (?:i am |im )?(?:sitting|lying) still",
        r"aa?raam (?:mein|me) bh?i dard"]},
    {"id": "worse_on_exertion", "label": "Worse on exertion, better with rest", "patterns": [
        r"(?:worse|comes? on|starts?|pain\w*|tight\w*|breathless\w*) (?:on|with|during|when|after) (?:exertion|exercis\w*|walking|climbing|effort|physical activity)",
        r"(?:relieved|better|eases?|goes away) (?:by|with|after|when (?:i )?) ?rest\w*", r"climbing (?:the )?stairs", r"chal\w* (?:se|par) dard"]},
    {"id": "worsening_exertional_pain", "label": "Chest pain coming on with less and less effort", "patterns": [
        r"less and less (?:effort|exertion|activity|walking)", r"(?:with|on|after) less (?:effort|exertion)",
        r"(?:pain|it) (?:comes|starts) (?:on )?(?:with|after) (?:less|smaller|minimal)", r"crescendo"]},
    {"id": "pleuritic_pain", "label": "Pain on breathing in deeply", "implies": ["chest_pain"], "patterns": [
        r"(?:pain\w*|hurts?|hurting)" + gap(3) + r"(?:when|while|on) (?:i )?(?:take a )?(?:deep )?(?:breath\w*|inhal\w*)",
        r"(?:deep breath\w*|breathing in)" + gap(3) + r"(?:hurts?|pain\w*)", r"pleuri\w*"]},
    {"id": "dizziness", "label": "Dizziness / light-headedness", "patterns": [
        r"dizz\w*", r"light ?headed\w*", r"giddy|giddiness", r"vertigo", r"(?:room|head) (?:is )?spinning",
        r"(?:about|going) to faint", r"chakk?ar\w*"]},
    {"id": "fainting", "label": "Fainting / passing out", "patterns": [
        r"fainted", r"fainting(?: spells?)?", r"pass(?:ed|es)? out", r"blacked out", r"(?:lost|loss of|losing) consciousness",
        r"syncope", r"be ?hosh\w*"]},
    # ---- allergy
    {"id": "allergen_exposure", "label": "Contact with something they are allergic to", "patterns": [
        r"allergen\w*", r"(?:ate|eaten|eating|eat|after) (?:some |a )?(?:peanuts?|nuts|shellfish|seafood|prawns|shrimps?)",
        r"(?:bee|wasp|insect|hornet) stings?", r"stung by", r"after (?:taking|an?) (?:injection|penicillin|new (?:medicine|medication|drug))",
        r"(?:something|food) (?:that )?(?:i am|im) allergic to", r"contact with (?:something|an?) allerg\w*"]},
    # ---- mind
    {"id": "anxiety_panic", "label": "Anxiety, panic or restlessness", "patterns": [
        r"anxi\w*", r"panic\w*", r"nervous\w*", r"restless\w*", r"(?:sense|feeling) of (?:impending )?doom",
        r"(?:afraid|scared|fear\w*|terrified)" + gap(4) + r"(?:die|dying|death)", r"fear of dying", r"ghabrahat", r"be ?chaini"]},
    {"id": "feeling_detached", "label": "Feeling detached or unreal", "patterns": [
        r"detach\w*", r"unreal", r"dereali[sz]ation", r"depersonali[sz]ation", r"out of (?:my )?body"]},
    {"id": "tingling_numbness", "label": "Tingling or numbness", "patterns": [
        r"tingl\w*", r"numb\w*", r"pins and needles", r"paraesthes\w*|paresthes\w*", r"sunn(?: ho\w*)?", r"jh?unjh?uni"]},
    # ---- blood
    {"id": "pale_skin", "label": "Pale skin", "patterns": [
        r"pale\w*", r"pallor", r"(?:looks?|looking) (?:washed out|white)", r"rang (?:peela|zard)", r"zard rang"]},
    {"id": "heavy_periods", "label": "Heavy or long periods", "patterns": [
        r"heavy (?:menstrual )?(?:periods?|menstruation|bleeding)", r"(?:periods?|menstruation|menses)" + gap(3) + r"(?:heavy|long|prolonged)",
        r"menorrhagia", r"zyada (?:periods?|haiz|mahwari)"]},
    # ---- skin (fungal infection)
    {"id": "skin_discolouration", "label": "Discoloured skin patches", "patterns": [
        r"discolou?r\w*", r"dischromic", r"(?:different|odd|altered|uneven|strange) (?:skin )?(?:colou?rs?|hues?|tones?)",
        r"colou?r different", r"hue is altered", r"(?:darkened|dark|white|light) (?:spots|patches|areas) on (?:my )?skin",
        r"darkened (?:spots|patches|areas)", r"daagh|dhabb?e"]},
    {"id": "skin_bumps", "label": "Bumps, lumps or nodules on the skin", "patterns": [
        r"bump\w*", r"lumps?", r"nodul\w*", r"(?:little|small|tiny) nodes", r"pimples?", r"knots?", r"knot like", r"breakouts?", r"eruptions?",
        r"phunsi\w*"]},
    # ---- diabetes
    {"id": "excessive_thirst", "label": "Excessive thirst", "patterns": [
        r"(?:very|excessively|always|constantly) thirsty", r"(?:excessive|increased|extreme|constant) thirst", r"polydipsia",
        r"drinking (?:a lot )?more water", r"drink\w* (?:lots|a lot) of water", r"pyaa?s (?:zyada|bohat)\w*"]},
    {"id": "polyuria", "label": "Passing large amounts of urine", "patterns": [
        r"polyuria", r"(?:large|huge) (?:amounts?|volumes?) of urine", r"(?:lot|lots) of urine", r"urinating (?:a lot )?more",
        r"(?:peshab|pishab) (?:zyada|bohat)"]},
    {"id": "slow_healing", "label": "Slow-healing wounds", "patterns": [
        r"slow(?:ly)? heal\w*", r"heal\w* (?:very |quite |really )?slowly", r"(?:reduced|poor) healing",
        r"(?:wounds?|cuts?|sores?)" + gap(4) + r"(?:not heal\w*|dont heal|wont heal|never heal)", r"sluggish wound",
        r"zakh\w* (?:der se|nahi) bh?ar\w*"]},
]

# ---------------------------------------------------------------- assembled vocabulary


def _build() -> list[dict]:
    symptoms = copy.deepcopy(V1_SYMPTOMS)
    by_id = {s["id"]: s for s in symptoms}
    for sid, edit in _EDITS.items():
        s = by_id[sid]
        for pattern in edit.get("drop", []):
            s["patterns"].remove(pattern)
        s["patterns"].extend(edit.get("add", []))
        if "label" in edit:
            s["label"] = edit["label"]
    return symptoms + copy.deepcopy(NEW_SYMPTOMS)


SYMPTOMS: list[dict] = _build()
SYMPTOM_IDS = [s["id"] for s in SYMPTOMS]
SYMPTOM_LABELS = {s["id"]: s["label"] for s in SYMPTOMS}
NEW_SYMPTOM_IDS = [s["id"] for s in NEW_SYMPTOMS]

SUPPRESSES: dict[str, list[str]] = {k: list(v) for k, v in V1_SUPPRESSES.items()}
SUPPRESSES.update({
    # "bumps on my neck" / "lump in my throat" are glands and swallowing, not skin bumps
    "swelled_lymph_nodes": ["skin_bumps"],
    "difficulty_swallowing": ["skin_bumps"],
    # green mucus from the nose is not sputum
    "purulent_nasal_discharge": ["phlegm", "rusty_sputum", "yellowish_skin"],
    # "about to faint" is dizziness, "light headed" is not a headache
    "dizziness": ["fainting", "headache"],
    # "wheezing" is not also a whistle-in stridor; a whoop is stridor, not wheeze
    "stridor": ["wheezing"],
    # "pain when breathing in" is not breathlessness
    "pleuritic_pain": ["breathlessness"],
    # "numbness" is not weakness; "anxious" is not low mood
    "anxiety_panic": ["mood_change"],
})

EXTRA_WORDS = V1_EXTRA_WORDS + [
    "dizzy", "dizziness", "lightheaded", "fainted", "fainting", "consciousness", "earache", "wheezing", "choking",
    "suffocating", "anxious", "anxiety", "panic", "tingling", "numbness", "periods", "menstruation", "discoloured",
    "discolored", "pimples", "nodules", "thirst", "thirsty", "healing", "radiating", "spreading", "pressure", "exertion",
]

# ---------------------------------------------------------------- patient history (risk factors, background)

HISTORY: list[dict] = [
    {"id": "hx_smoker", "label": "Smokes"},
    {"id": "hx_former_smoker", "label": "Former smoker"},
    {"id": "hx_secondhand_smoke", "label": "Daily second-hand smoke"},
    {"id": "hx_alcohol", "label": "Heavy alcohol use"},
    {"id": "hx_iv_drugs", "label": "Injects drugs"},
    {"id": "hx_obesity", "label": "Overweight / obese"},
    {"id": "hx_underweight", "label": "Underweight (BMI under 18.5)"},
    {"id": "hx_poor_diet", "label": "Poor diet"},
    {"id": "hx_exercise", "label": "Exercises regularly"},
    {"id": "hx_diabetes", "label": "Known diabetes"},
    {"id": "hx_hypertension", "label": "High blood pressure"},
    {"id": "hx_high_cholesterol", "label": "High cholesterol"},
    {"id": "hx_heart_disease", "label": "Previous heart attack or angina"},
    {"id": "hx_heart_failure", "label": "Heart failure"},
    {"id": "hx_stroke", "label": "Previous stroke"},
    {"id": "hx_vascular_disease", "label": "Poor circulation"},
    {"id": "hx_family_heart_disease", "label": "Family heart disease before 50"},
    {"id": "hx_kidney_disease", "label": "Chronic kidney disease"},
    {"id": "hx_anaemia", "label": "Previous anaemia"},
    {"id": "hx_family_anaemia", "label": "Family history of anaemia"},
    {"id": "hx_anticoagulant", "label": "Takes blood thinners"},
    {"id": "hx_asthma", "label": "Known asthma"},
    {"id": "hx_copd", "label": "Known COPD"},
    {"id": "hx_pneumonia", "label": "Previous pneumonia"},
    {"id": "hx_atopy", "label": "Prone to allergies"},
    {"id": "hx_family_atopy", "label": "Family allergies or asthma"},
    {"id": "hx_food_allergy", "label": "Known severe food allergy"},
    {"id": "hx_sinus_disease", "label": "Chronic sinusitis, nasal polyps or deviated septum"},
    {"id": "hx_gerd", "label": "Known reflux disease"},
    {"id": "hx_hiatal_hernia", "label": "Hiatal hernia"},
    {"id": "hx_recent_cold", "label": "Cold in the last 2 weeks"},
    {"id": "hx_recent_ear_infection", "label": "Recently treated for an ear infection"},
    {"id": "hx_sick_contact", "label": "Contact with someone with similar symptoms"},
    {"id": "hx_pertussis_contact", "label": "Contact with whooping cough"},
    {"id": "hx_crowding", "label": "Crowded home or daycare"},
    {"id": "hx_urban", "label": "Lives in a big city"},
    {"id": "hx_occupational_exposure", "label": "Works in farming, construction or mining"},
    {"id": "hx_hiv", "label": "HIV"},
    {"id": "hx_immunosuppressed", "label": "Immunosuppressed"},
    {"id": "hx_steroids", "label": "Takes corticosteroids"},
    {"id": "hx_recent_surgery", "label": "Surgery in the last month"},
    {"id": "hx_pregnant", "label": "Pregnant"},
    {"id": "hx_anxiety", "label": "Chronic anxiety"},
    {"id": "hx_depression", "label": "Depression"},
    {"id": "hx_family_psychiatric", "label": "Family psychiatric illness"},
    {"id": "hx_migraine", "label": "Migraine (self or family)"},
    {"id": "hx_head_trauma", "label": "Previous head injury"},
    {"id": "hx_fibromyalgia", "label": "Fibromyalgia"},
    {"id": "hx_parkinsons", "label": "Parkinson's disease"},
]
HISTORY_IDS = [h["id"] for h in HISTORY]
HISTORY_LABELS = {h["id"]: h["label"] for h in HISTORY}
