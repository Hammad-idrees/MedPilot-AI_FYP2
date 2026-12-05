"""Stage ① fallback: MedGemma reads the patient's words when our matcher recognises too little.

The matcher runs first (fast, free, tested). Only when it finds fewer than MIN_FINDINGS distinct symptoms is the
language model asked, and then:
  * it may only choose ids from our symptom list (anything else is dropped and counted);
  * it must quote the patient's words for each symptom (kept as evidence for the doctor to check);
  * whatever the matcher already found stays; the model only adds;
  * if the model fails or answers in a wrong format, the matcher's findings are returned unchanged.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field

from ..data.ddxplus import _expand
from ..data.vocabulary import SYMPTOM_LABELS
from ..pipeline import MIN_FINDINGS
from ..schemas import CaseInput, Finding, Findings
from .base import BackendUnavailable, LLMBackend
from .json_out import parse_object

SYSTEM = (
    "You extract symptoms from a patient's description for a diagnosis program. The text may be English, Urdu or "
    "Roman Urdu, with spelling mistakes. Rules: use ONLY ids from the given list; each phrase of the patient maps to "
    "the ONE closest id; never infer a consequence or a cause (heavy sweating is sweating, not dehydration); include "
    "a symptom only if the patient's words say it; the quote must be the patient's exact words. Answer with JSON only."
)

EXAMPLES = """Example
Patient: "bukhar bohat tez hai 3 din se, sar mein dard, ulti nahi"
Answer: {"present": [{"id": "fever_high", "quote": "bukhar bohat tez"}, {"id": "headache", "quote": "sar mein dard"}],
 "absent": [{"id": "vomiting", "quote": "ulti nahi"}]}

Example
Patient: "seene mein dard, baayen kandhe tak jata hai, thanda paseena"
Answer: {"present": [{"id": "chest_pain", "quote": "seene mein dard"}, {"id": "pain_radiating", "quote": "baayen kandhe tak jata hai"},
 {"id": "sweating", "quote": "thanda paseena"}], "absent": []}

Example
Patient: "pait kharab, baar baar bathroom ja raha hoon, kamzori"
Answer: {"present": [{"id": "diarrhoea", "quote": "baar baar bathroom"}, {"id": "fatigue", "quote": "kamzori"}],
 "absent": []}"""


def symptom_list(labels: dict[str, str]) -> str:
    return "\n".join(f"{sid}: {label}" for sid, label in sorted(labels.items()))


def build_prompt(text: str, labels: dict[str, str]) -> str:
    return (f"Symptom ids (id: meaning):\n{symptom_list(labels)}\n\n{EXAMPLES}\n\n"
            f'Now this patient.\nPatient: "{text}"\n'
            'Answer: {"present": [{"id": ..., "quote": ...}], "absent": [{"id": ..., "quote": ...}]}')


@dataclass
class ExtractionResult:
    present: dict[str, str] = field(default_factory=dict)   # id -> quote
    absent: dict[str, str] = field(default_factory=dict)
    dropped: list[str] = field(default_factory=list)         # ids the model gave that failed a check, with the reason
    ok: bool = False
    raw: str = ""                                            # the model's answer, for the audit


def _words(text: str) -> list[str]:
    return re.findall(r"[a-z0-9؀-ۿ]+", text.lower())


def quote_found(quote: str, patient_text: str, min_share: float = 0.6) -> bool:
    """The quote must really be the patient's words: most of its words appear in what the patient wrote."""
    words = _words(quote)
    if not words:
        return False
    said = set(_words(patient_text))
    return sum(w in said for w in words) / len(words) >= min_share


def _one_id_per_quote(found: dict[str, str], known: set[str], dropped: list[str]) -> None:
    """A phrase maps to one symptom. When the model gives several ids for the same words: keep the one that implies
    the others (chest pressure -> chest pain), or the one our matcher already found; otherwise it is ambiguous and
    all are dropped (e.g. "bohat paseena" as sweating AND dehydration)."""
    by_quote: dict[str, list[str]] = {}
    for sid, quote in found.items():
        by_quote.setdefault(" ".join(_words(quote)), []).append(sid)
    for quote, ids in by_quote.items():
        if len(ids) < 2 or not quote:
            continue
        keep = [s for s in ids if set(ids) <= _expand({s})] or [s for s in ids if s in known]
        for s in ids:
            if s not in keep[:1] and s not in _expand(set(keep[:1])):
                found.pop(s)
                dropped.append(f"{s} (same words as another symptom)")


def read_answer(text: str, labels: dict[str, str], patient_text: str | None = None,
                known: set[str] | None = None) -> ExtractionResult:
    """Parses and checks the model's answer. With patient_text, every quote must be found in it."""
    data = parse_object(text, keys=("present", "absent"))
    result = ExtractionResult()
    if data is None:
        return result
    for key, target in (("present", result.present), ("absent", result.absent)):
        items = data.get(key) or []
        if not isinstance(items, list):
            return ExtractionResult()
        for item in items:
            sid = item.get("id") if isinstance(item, dict) else item
            if not isinstance(sid, str):
                continue
            sid = sid.strip()
            quote = str(item.get("quote", "")).strip() if isinstance(item, dict) else ""
            if sid not in labels:
                result.dropped.append(sid)
            elif patient_text is not None and not quote_found(quote, patient_text):
                result.dropped.append(f"{sid} (quote not in the patient's words)")
            else:
                target[sid] = quote
    for sid in set(result.present) & set(result.absent):  # contradictory: trust neither
        result.present.pop(sid)
        result.absent.pop(sid)
    if patient_text is not None:
        _one_id_per_quote(result.present, known or set(), result.dropped)
    result.ok = True
    return result


class LLMFallbackExtractor:
    """Wraps a matcher-based extractor; asks the language model only when the matcher finds too little."""

    def __init__(self, base, backend: LLMBackend, labels: dict[str, str] | None = None) -> None:
        self.base, self.backend = base, backend
        self.labels = labels or SYMPTOM_LABELS
        self.last: ExtractionResult | None = None   # for the report / audit

    def distinct_count(self, findings: Findings) -> int:
        count = getattr(self.base, "distinct_count", None)
        return count(findings) if count else len(findings.present)

    def extract(self, case: CaseInput) -> Findings:
        findings = self.base.extract(case)
        self.last = None
        text = " ".join(s for s in case.symptoms if s and s.strip())
        if not text or self.distinct_count(findings) >= MIN_FINDINGS:
            return findings
        try:
            completion = self.backend.generate(SYSTEM, build_prompt(text, self.labels), max_tokens=400)
        except BackendUnavailable:
            return findings
        result = read_answer(completion.text, self.labels, patient_text=text, known={f.id for f in findings.items})
        result.raw = completion.text
        self.last = result
        if not result.ok:
            return findings
        return merge(findings, result, self.labels)


def merge(findings: Findings, result: ExtractionResult, labels: dict[str, str]) -> Findings:
    """Adds the model's symptoms to the matcher's; the matcher's (and the patient's answers) win any conflict."""
    known = {f.id for f in findings.items}
    added_present = _expand(set(result.present)) - known
    items = list(findings.items)
    items += [Finding(id=s, label=labels.get(s, s), present=True, source="llm", evidence=result.present.get(s) or None)
              for s in sorted(added_present) if s in labels]
    items += [Finding(id=s, label=labels[s], present=False, source="llm", evidence=q or None)
              for s, q in sorted(result.absent.items()) if s not in known and s not in added_present]
    return Findings(items=items, unrecognised=findings.unrecognised)
