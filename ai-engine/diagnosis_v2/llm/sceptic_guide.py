"""What each of the sceptic's objections means for this patient, as one short action for the doctor.

The sceptic may only restate general facts from StatPearls ("Hemoptysis may occur as early active TB progresses"),
because the checker can verify those and not claims about the patient. This turns each verified fact into what it
implies here, by comparing it with the patient's findings. It never adds medical content of its own:

    examine  the fact names an examination sign the patient's record cannot hold  -> "Examine for: wheezing"
    ask      it names symptoms the patient was not asked about                    -> "Ask about: blood in sputum"
    against  it names symptoms the patient said are absent                         -> "Reported absent: ..."
    test     it says symptoms are not enough or names a test                       -> "Confirm with a test"
    fits     it names symptoms the patient has                                     -> "Fits: cough, fever"
    note     none of these
"""
from __future__ import annotations

import re
from functools import lru_cache

from ..data.diseases import DISEASE_LABELS
from ..data.vocabulary import SYMPTOM_LABELS
from ..schemas import Findings

# Examination signs (found by the doctor, not reported by the patient); our symptom list has no ids for them.
EXAM_SIGNS = {
    r"\bwheez": "wheezing", r"\bcrackles?\b|\brales\b|\bcrepitations?\b": "crackles", r"\bstridor\b": "stridor",
    r"\bmurmurs?\b": "a heart murmur", r"\bhepatomegaly\b": "an enlarged liver", r"\bsplenomegaly\b": "an enlarged spleen",
    r"\blymphadenopathy\b|\bswollen (lymph )?nodes\b": "swollen lymph nodes", r"\bjaundice|\bicter": "jaundice",
    r"\bneck stiffness\b|\bnuchal rigidity\b": "neck stiffness", r"\btenderness\b": "tenderness",
    r"\bdullness\b": "dullness on percussion", r"\bpallor\b": "pallor", r"\bpetechiae\b": "petechiae",
    r"\bbronchial breath": "bronchial breath sounds", r"\btachypn": "fast breathing",
}
TEST_WORDS = re.compile(
    r"\b(test|tests|testing|x-?ray|radiograph|imaging|ct|smear|smears|culture|serology|antigen|antibody|pcr|"
    r"laboratory|blood count|biopsy|ecg|spirometry|sputum examination)\b|confirm|establish the diagnosis|"
    r"sufficiently (sensitive|specific)|not (enough|sufficient) to (diagnose|establish)", re.I)


@lru_cache(maxsize=1)
def _matcher():
    from diagnosis_engine.matcher import SymptomMatcher

    return SymptomMatcher()


def _labels(ids) -> list[str]:
    return [SYMPTOM_LABELS.get(s, s).lower() for s in sorted(ids)]


def guide(text: str, findings: Findings, disease: str | None = None) -> dict:
    """{"kind", "disease", "diseaseLabel", "items", "action"} for one objection sentence."""
    lower = text.lower()
    signs = list(dict.fromkeys(name for pattern, name in EXAM_SIGNS.items() if re.search(pattern, lower)))
    matched = _matcher().match_items([text])
    mentioned = (matched.present | matched.negated) & set(SYMPTOM_LABELS)
    present, absent = findings.present, findings.absent
    # a sign we detect ourselves (wheezes) can also be read as a symptom (breathlessness): the sign decides
    missing = {s for s in mentioned if s not in present and s not in absent}
    against = {s for s in mentioned if s in absent}
    fits = {s for s in mentioned if s in present}
    out = {"disease": disease, "diseaseLabel": DISEASE_LABELS.get(disease) if disease else None}

    if signs:
        return {**out, "kind": "examine", "items": signs, "action": "Examine for: " + ", ".join(signs)}
    if against:
        return {**out, "kind": "against", "items": _labels(against),
                "action": "Reported absent: " + ", ".join(_labels(against)) + (f" (counts against {out['diseaseLabel']})" if disease else "")}
    if missing:
        return {**out, "kind": "ask", "items": _labels(missing), "action": "Ask about: " + ", ".join(_labels(missing))}
    if TEST_WORDS.search(text):
        return {**out, "kind": "test", "items": [], "action": "Symptoms alone are not enough: confirm with a test"}
    if fits:
        return {**out, "kind": "fits", "items": _labels(fits), "action": "Fits: " + ", ".join(_labels(fits))}
    return {**out, "kind": "note", "items": [], "action": None}
