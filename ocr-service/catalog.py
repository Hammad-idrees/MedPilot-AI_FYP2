"""Canonical lab tests: aliases for name matching, panel for report-type
detection, and fallback adult reference ranges used only when the report
itself prints no range. Ranges are keyed by normalized unit so a default is
never applied to a value reported in a different unit."""

import re

# unit groups -> normalized key used for comparing units
_UNIT_EQUIVALENTS = {
    "g/dl": "g/dl",
    "gm/dl": "g/dl",
    "gms/dl": "g/dl",
    "gm%": "g/dl",
    "g/l": "g/l",
    "mg/dl": "mg/dl",
    "mmol/l": "mmol/l",
    "umol/l": "umol/l",
    "u/l": "u/l",
    "iu/l": "u/l",
    "miu/l": "miu/l",
    "uiu/ml": "miu/l",
    "miu/ml": "miu/ml",
    "ng/ml": "ng/ml",
    "ng/dl": "ng/dl",
    "pg/ml": "pg/ml",
    "pmol/l": "pmol/l",
    "nmol/l": "nmol/l",
    "ug/dl": "ug/dl",
    "mg/l": "mg/l",
    "meq/l": "mmol/l",
    "fl": "fl",
    "pg": "pg",
    "%": "%",
    "mm/hr": "mm/hr",
    "mm/1sthr": "mm/hr",
    "mm/1hr": "mm/hr",
    "10^3/ul": "10^3/ul",
    "x10^3/ul": "10^3/ul",
    "10^9/l": "10^3/ul",
    "x10^9/l": "10^3/ul",
    "k/ul": "10^3/ul",
    "thou/ul": "10^3/ul",
    "10^3/mm3": "10^3/ul",
    "10^6/ul": "10^6/ul",
    "x10^6/ul": "10^6/ul",
    "10^12/l": "10^6/ul",
    "x10^12/l": "10^6/ul",
    "m/ul": "10^6/ul",
    "mill/cumm": "10^6/ul",
    "million/cumm": "10^6/ul",
    "millions/cumm": "10^6/ul",
    "/cumm": "/cumm",
    "cells/cumm": "/cumm",
    "/mm3": "/cumm",
    "/ul": "/cumm",
    "cumm": "/cumm",
    "cells/ul": "/cumm",
    "cells/mm3": "/cumm",
}

# Units that appear on reports for tests outside the catalogue (clotting times, ratios, ...). They are recognised as units
# but carry no default ranges.
_OTHER_KNOWN_UNITS = {"sec", "secs", "second", "seconds", "ratio", "iu", "iu/ml", "u/ml", "mg/g", "ml/min", "mm", "mmol/mol", "g/24hr", "mg/24hr"}

# How a normalized unit is written when the catalogue supplies it.
_UNIT_DISPLAY = {
    "g/dl": "g/dL", "g/l": "g/L", "mg/dl": "mg/dL", "mmol/l": "mmol/L", "umol/l": "umol/L", "u/l": "U/L",
    "miu/l": "mIU/L", "ng/ml": "ng/mL", "ng/dl": "ng/dL", "pg/ml": "pg/mL", "ug/dl": "ug/dL", "mg/l": "mg/L",
    "fl": "fL", "pg": "pg", "%": "%", "mm/hr": "mm/hr", "10^3/ul": "10^3/uL", "10^6/ul": "10^6/uL", "/cumm": "/cumm",
}


def normalize_unit(unit):
    if not unit:
        return ""
    u = unit.lower().strip()
    u = u.replace("µ", "u").replace("μ", "u").replace(" ", "")
    u = u.replace("³", "^3").replace("⁶", "^6").replace("⁹", "^9").replace("¹²", "^12")
    u = u.replace("*", "^").replace("x10", "10").replace("×10", "10")
    u = re.sub(r"10e(\d+)", r"10^\1", u)
    u = re.sub(r"^10(\d+)/", r"10^\1/", u)
    return _UNIT_EQUIVALENTS.get(u, _UNIT_EQUIVALENTS.get("x" + u, u))


def is_known_unit(unit):
    """True when the text is a unit this service knows: a catalogue unit (or spelling of one) or another common report unit."""
    nu = normalize_unit(unit)
    if not nu:
        return False
    return nu in _UNIT_EQUIVALENTS.values() or nu in _UNIT_EQUIVALENTS or nu in _OTHER_KNOWN_UNITS


def _r(units, low, high, sex=None):
    return {"units": units, "low": low, "high": high, "sex": sex}


# code: (canonical name, panel, aliases, default ranges)
TESTS = {
    # --- Complete Blood Count ---
    "HGB": ("Hemoglobin", "CBC", ["hemoglobin", "haemoglobin", "hb", "hgb", "hb%"], [
        _r(["g/dl"], 13.0, 17.0, "MALE"), _r(["g/dl"], 12.0, 15.5, "FEMALE"),
        _r(["g/l"], 130, 170, "MALE"), _r(["g/l"], 120, 155, "FEMALE"),
    ]),
    "RBC": ("RBC Count", "CBC", ["rbc", "rbc count", "red blood cells", "red blood cell count", "total rbc", "erythrocytes", "red cell count"], [
        _r(["10^6/ul"], 4.5, 5.9, "MALE"), _r(["10^6/ul"], 4.1, 5.1, "FEMALE"),
    ]),
    "WBC": ("WBC Count", "CBC", ["wbc", "wbc count", "white blood cells", "white blood cell count", "total leucocyte count", "total leukocyte count", "tlc", "leucocytes", "leukocytes", "total wbc count"], [
        _r(["10^3/ul"], 4.0, 11.0), _r(["/cumm"], 4000, 11000),
    ]),
    "PLT": ("Platelet Count", "CBC", ["platelets", "platelet count", "plt", "platelet", "thrombocytes"], [
        _r(["10^3/ul"], 150, 400), _r(["/cumm"], 150000, 400000),
    ]),
    "HCT": ("Hematocrit (HCT)", "CBC", ["hematocrit", "haematocrit", "hct", "pcv", "packed cell volume"], [
        _r(["%"], 40, 52, "MALE"), _r(["%"], 36, 46, "FEMALE"),
    ]),
    "MCV": ("MCV", "CBC", ["mcv", "mean corpuscular volume", "mean cell volume"], [_r(["fl"], 80, 100)]),
    "MCH": ("MCH", "CBC", ["mch", "mean corpuscular hemoglobin", "mean corpuscular haemoglobin", "mean cell hemoglobin"], [_r(["pg"], 27, 33)]),
    "MCHC": ("MCHC", "CBC", ["mchc", "mean corpuscular hemoglobin concentration", "mean corpuscular haemoglobin concentration"], [_r(["g/dl"], 32, 36)]),
    "RDW": ("RDW", "CBC", ["rdw", "rdw-cv", "rdw cv", "red cell distribution width"], [_r(["%"], 11.5, 14.5)]),
    "NEUT": ("Neutrophils", "CBC", ["neutrophils", "neutrophil", "polymorphs", "neut"], [_r(["%"], 40, 75)]),
    "LYMPH": ("Lymphocytes", "CBC", ["lymphocytes", "lymphocyte", "lymph"], [_r(["%"], 20, 45)]),
    "MONO": ("Monocytes", "CBC", ["monocytes", "monocyte", "mono"], [_r(["%"], 2, 10)]),
    "EOS": ("Eosinophils", "CBC", ["eosinophils", "eosinophil", "eos"], [_r(["%"], 1, 6)]),
    "BASO": ("Basophils", "CBC", ["basophils", "basophil", "baso"], [_r(["%"], 0, 1)]),
    "ESR": ("ESR", "CBC", ["esr", "erythrocyte sedimentation rate", "sed rate"], [
        _r(["mm/hr"], 0, 15, "MALE"), _r(["mm/hr"], 0, 20, "FEMALE"),
    ]),
    # --- Lipid profile ---
    "CHOL": ("Total Cholesterol", "LIPID", ["total cholesterol", "cholesterol", "serum cholesterol", "cholesterol total"], [
        _r(["mg/dl"], None, 200), _r(["mmol/l"], None, 5.2),
    ]),
    "LDL": ("LDL Cholesterol", "LIPID", ["ldl", "ldl cholesterol", "ldl-c", "ldl-cholesterol", "low density lipoprotein"], [
        _r(["mg/dl"], None, 130), _r(["mmol/l"], None, 3.4),
    ]),
    "HDL": ("HDL Cholesterol", "LIPID", ["hdl", "hdl cholesterol", "hdl-c", "hdl-cholesterol", "high density lipoprotein"], [
        _r(["mg/dl"], 40, None, "MALE"), _r(["mg/dl"], 50, None, "FEMALE"),
    ]),
    "TRIG": ("Triglycerides", "LIPID", ["triglycerides", "triglyceride", "tg", "serum triglycerides"], [
        _r(["mg/dl"], None, 150), _r(["mmol/l"], None, 1.7),
    ]),
    "VLDL": ("VLDL Cholesterol", "LIPID", ["vldl", "vldl cholesterol", "vldl-c"], [_r(["mg/dl"], None, 30)]),
    # --- Glucose ---
    "GLU_F": ("Fasting Blood Glucose", "GLUCOSE", ["fasting blood sugar", "fasting blood glucose", "fbs", "fasting glucose", "glucose fasting", "blood sugar fasting", "fasting plasma glucose", "fpg"], [
        _r(["mg/dl"], 70, 100), _r(["mmol/l"], 3.9, 5.6),
    ]),
    "GLU_R": ("Random Blood Glucose", "GLUCOSE", ["random blood sugar", "random blood glucose", "rbs", "random glucose", "glucose random", "blood sugar random"], [
        _r(["mg/dl"], 70, 140), _r(["mmol/l"], 3.9, 7.8),
    ]),
    "HBA1C": ("HbA1c", "GLUCOSE", ["hba1c", "hb a1c", "hemoglobin a1c", "glycated hemoglobin", "glycated haemoglobin", "glycosylated hemoglobin", "a1c"], [_r(["%"], 4.0, 5.6)]),
    # --- Liver function ---
    "TBIL": ("Total Bilirubin", "LFT", ["total bilirubin", "bilirubin total", "serum bilirubin", "bilirubin", "t. bilirubin"], [
        _r(["mg/dl"], 0.1, 1.2), _r(["umol/l"], 2, 21),
    ]),
    "DBIL": ("Direct Bilirubin", "LFT", ["direct bilirubin", "bilirubin direct", "conjugated bilirubin", "d. bilirubin"], [_r(["mg/dl"], 0.0, 0.3)]),
    "IBIL": ("Indirect Bilirubin", "LFT", ["indirect bilirubin", "bilirubin indirect", "unconjugated bilirubin"], [_r(["mg/dl"], 0.1, 1.0)]),
    "ALT": ("ALT (SGPT)", "LFT", ["alt", "sgpt", "alt (sgpt)", "sgpt (alt)", "alanine aminotransferase", "alanine transaminase"], [_r(["u/l"], 7, 56)]),
    "AST": ("AST (SGOT)", "LFT", ["ast", "sgot", "ast (sgot)", "sgot (ast)", "aspartate aminotransferase", "aspartate transaminase"], [_r(["u/l"], 10, 40)]),
    "ALP": ("Alkaline Phosphatase", "LFT", ["alkaline phosphatase", "alp", "alk phos", "alk. phosphatase"], [_r(["u/l"], 44, 147)]),
    "GGT": ("GGT", "LFT", ["ggt", "gamma gt", "gamma-gt", "gamma glutamyl transferase", "ggtp"], [_r(["u/l"], 9, 48)]),
    "TP": ("Total Protein", "LFT", ["total protein", "serum protein", "total proteins", "protein total"], [_r(["g/dl"], 6.0, 8.3)]),
    "ALB": ("Albumin", "LFT", ["albumin", "serum albumin"], [_r(["g/dl"], 3.5, 5.0)]),
    "GLOB": ("Globulin", "LFT", ["globulin", "serum globulin"], [_r(["g/dl"], 2.0, 3.5)]),
    # --- Renal function / electrolytes ---
    "UREA": ("Urea", "RFT", ["urea", "blood urea", "serum urea"], [_r(["mg/dl"], 15, 45)]),
    "BUN": ("BUN", "RFT", ["bun", "blood urea nitrogen", "urea nitrogen"], [_r(["mg/dl"], 7, 20)]),
    "CREA": ("Creatinine", "RFT", ["creatinine", "serum creatinine", "s. creatinine", "creat"], [
        _r(["mg/dl"], 0.7, 1.3, "MALE"), _r(["mg/dl"], 0.6, 1.1, "FEMALE"),
        _r(["umol/l"], 62, 115, "MALE"), _r(["umol/l"], 53, 97, "FEMALE"),
    ]),
    "URIC": ("Uric Acid", "RFT", ["uric acid", "serum uric acid", "s. uric acid"], [
        _r(["mg/dl"], 3.4, 7.0, "MALE"), _r(["mg/dl"], 2.4, 6.0, "FEMALE"),
    ]),
    "NA": ("Sodium", "RFT", ["sodium", "na", "na+", "serum sodium", "s. sodium"], [_r(["mmol/l"], 135, 145)]),
    "K": ("Potassium", "RFT", ["potassium", "k", "k+", "serum potassium", "s. potassium"], [_r(["mmol/l"], 3.5, 5.1)]),
    "CL": ("Chloride", "RFT", ["chloride", "cl", "cl-", "serum chloride"], [_r(["mmol/l"], 98, 107)]),
    "HCO3": ("Bicarbonate", "RFT", ["bicarbonate", "hco3", "total co2", "co2"], [_r(["mmol/l"], 22, 29)]),
    "CA": ("Calcium", "RFT", ["calcium", "serum calcium", "total calcium", "s. calcium"], [_r(["mg/dl"], 8.5, 10.5), _r(["mmol/l"], 2.1, 2.6)]),
    "PHOS": ("Phosphorus", "RFT", ["phosphorus", "phosphate", "inorganic phosphorus", "serum phosphorus"], [_r(["mg/dl"], 2.5, 4.5)]),
    "MG": ("Magnesium", "RFT", ["magnesium", "serum magnesium"], [_r(["mg/dl"], 1.7, 2.2)]),
    # --- Thyroid ---
    "TSH": ("TSH", "THYROID", ["tsh", "thyroid stimulating hormone", "s. tsh", "tsh (ultrasensitive)"], [_r(["miu/l"], 0.4, 4.0)]),
    "T3": ("Total T3", "THYROID", ["t3", "total t3", "triiodothyronine"], [_r(["ng/dl"], 80, 200)]),
    "T4": ("Total T4", "THYROID", ["t4", "total t4", "thyroxine"], [_r(["ug/dl"], 5.0, 12.0)]),
    "FT3": ("Free T3", "THYROID", ["ft3", "free t3", "free triiodothyronine"], [_r(["pg/ml"], 2.3, 4.2)]),
    "FT4": ("Free T4", "THYROID", ["ft4", "free t4", "free thyroxine"], [_r(["ng/dl"], 0.8, 1.8)]),
    # --- Others ---
    "VITD": ("Vitamin D (25-OH)", "OTHER", ["vitamin d", "25-oh vitamin d", "25 oh vitamin d", "vitamin d3", "25-hydroxy vitamin d", "vit d"], [_r(["ng/ml"], 30, 100)]),
    "B12": ("Vitamin B12", "OTHER", ["vitamin b12", "vit b12", "b12", "cobalamin"], [_r(["pg/ml"], 200, 900)]),
    "FERR": ("Ferritin", "OTHER", ["ferritin", "serum ferritin"], [
        _r(["ng/ml"], 24, 336, "MALE"), _r(["ng/ml"], 11, 307, "FEMALE"),
    ]),
    "IRON": ("Serum Iron", "OTHER", ["serum iron", "iron"], [_r(["ug/dl"], 60, 170)]),
    "CRP": ("CRP", "OTHER", ["crp", "c-reactive protein", "c reactive protein"], [_r(["mg/l"], None, 5)]),
}

PANEL_NAMES = {
    "CBC": "Complete Blood Count (CBC)",
    "LIPID": "Lipid Profile",
    "GLUCOSE": "Blood Glucose",
    "LFT": "Liver Function Test (LFT)",
    "RFT": "Renal Function Test (RFT)",
    "THYROID": "Thyroid Function Test (TFT)",
}

# Header phrases that name the report type directly (checked before inferring from tests).
REPORT_TYPE_PATTERNS = [
    (r"complete blood (count|picture)|\bcbc\b|hematology|haematology|blood cp\b", PANEL_NAMES["CBC"]),
    (r"lipid (profile|panel)", PANEL_NAMES["LIPID"]),
    (r"liver function|\blft\b", PANEL_NAMES["LFT"]),
    (r"renal function|kidney function|\brft\b|\bkft\b", PANEL_NAMES["RFT"]),
    (r"thyroid (function|profile)|\btft\b", PANEL_NAMES["THYROID"]),
    (r"\bhba1c\b|glycated", "HbA1c"),
    (r"blood (sugar|glucose)", PANEL_NAMES["GLUCOSE"]),
    (r"electrolytes", "Serum Electrolytes"),
    (r"urine (r/e|routine|analysis|examination)|urinalysis", "Urine Routine Examination"),
]


def _norm_name(text):
    text = text.lower().replace("haem", "hem")
    text = re.sub(r"[^a-z0-9%+\- ]", " ", text)
    return re.sub(r"\s+", " ", text).strip()


# alias (normalized) -> code, longest aliases first so "total bilirubin" wins over "bilirubin"
_ALIASES = sorted(
    ((_norm_name(alias), code) for code, (_, _, aliases, _) in TESTS.items() for alias in aliases),
    key=lambda pair: -len(pair[0]),
)


_EXACT = {}
for _alias, _code in _ALIASES:
    _EXACT.setdefault(_alias, _code)

# Names containing these words describe a different measurement than the alias they contain
# (e.g. "Non-HDL Cholesterol", "Albumin/Globulin Ratio", "Urine Albumin").
_SUBSTRING_BLOCKERS = re.compile(r"\b(non|ratio|urine|urinary|index|anti|csf|stool)\b")


def match_test(name):
    """Return the catalog code for a raw test name, or None."""
    n = _norm_name(name)
    if not n:
        return None
    outside = _norm_name(re.sub(r"\(.*?\)", " ", name))
    inside = [_norm_name(p) for p in re.findall(r"\((.*?)\)", name)]
    for candidate in [n, outside, *inside]:
        if candidate in _EXACT:
            return _EXACT[candidate]
    if _SUBSTRING_BLOCKERS.search(n.replace("-", " ")):
        return None
    padded = f" {outside or n} "
    for alias, code in _ALIASES:
        # very short aliases (k, na, cl, hb) must match the whole name, never a substring
        if len(alias) >= 3 and f" {alias} " in padded:
            return code
    return None


def canonical_name(code):
    return TESTS[code][0]


def panel_of(code):
    return TESTS[code][1]


def catalogue_unit(code):
    """The unit the catalogue uses for a test (its first default range), written for display; "" if it has none."""
    ranges = TESTS[code][3] if code in TESTS else []
    if not ranges:
        return ""
    unit = ranges[0]["units"][0]
    return _UNIT_DISPLAY.get(unit, unit)


def default_range(code, unit, sex):
    """Fallback range for a test in the given unit; None if no unit-compatible default exists."""
    nu = normalize_unit(unit)
    if not nu:
        return None
    candidates = [r for r in TESTS[code][3] if nu in r["units"]]
    if not candidates:
        return None
    sexed = [r for r in candidates if r["sex"] == sex]
    if sexed:
        return sexed[0]
    unsexed = [r for r in candidates if r["sex"] is None]
    if unsexed:
        return unsexed[0]
    # sex unknown but only sex-specific ranges exist: span both so we don't over-flag
    lows = [r["low"] for r in candidates if r["low"] is not None]
    highs = [r["high"] for r in candidates if r["high"] is not None]
    return {"low": min(lows) if lows else None, "high": max(highs) if highs else None}
