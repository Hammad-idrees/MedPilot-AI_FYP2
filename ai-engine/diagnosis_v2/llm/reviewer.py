"""Stage ⑥ (Phase 6): MedGemma reviews a finished report when the case is uncertain or serious.

The review explains and checks; it never changes a probability. To make a small model's answer checkable, it
answers with ids from our own lists, and every id is verified:
  * per disease (only the ones in the report): which present findings support it, which findings argue against it
    (a reported "no", or a typical symptom that was not reported);
  * don't-miss: a serious disease from our 30 that should be ruled out, with a reason;
  * up to 5 tests to order.
Ids the model invents are dropped and counted; `verified` is True only when nothing had to be dropped.
The readable text is built from the checked structure, not copied from the model.
"""
from __future__ import annotations

import calendar

from ..data.diseases import DISEASES, DISEASE_IDS, DISEASE_LABELS, URGENCY
from ..data.vocabulary import SYMPTOM_LABELS
from ..schemas import CaseInput, DiagnosisReport, Review, Status
from .base import BackendUnavailable, LLMBackend
from .json_out import parse_object

TOP_K = 5                  # diseases from the report shown to the reviewer
SERIOUS_MIN_P = 0.02       # an emergency disease at or above this probability triggers a review
MAX_TESTS = 5
RED_FLAGS = {d["id"]: d.get("red_flags", []) for d in DISEASES}

SYSTEM = (
    "You are a senior physician reviewing the output of a diagnosis program for a doctor in Pakistan. The "
    "probabilities come from a validated statistical model: do not change them or give new ones. Check the "
    "reasoning: which findings support or argue against each listed disease, which serious disease must not be "
    "missed, and which tests would decide. Use ONLY the ids given. Answer with JSON only."
)

ANSWER_FORMAT = """Answer format:
{"summary": "one or two sentences for the doctor",
 "diseases": [{"id": "<disease id from the report>", "supports": ["<present finding id>"],
               "against": ["<finding id: reported absent, or typical but not reported>"], "note": "short"}],
 "dont_miss": [{"id": "<disease id from the full list>", "reason": "short"}],
 "tests": ["<test name>"]}"""


def should_review(report: DiagnosisReport) -> bool:
    """Review when the model is unsure, when an emergency disease is a real possibility, or when some findings came
    from the language model (a wrong extraction changes the diagnosis, so a second look is needed)."""
    if report.status is Status.INSUFFICIENT or not report.diseases:
        return False
    if report.status is Status.UNCERTAIN or any(f.source == "llm" for f in report.findings.items):
        return True
    in_set = set(report.answer_set.diseases) if report.answer_set else set()
    return any(URGENCY.get(d.disease) == "emergency" and (d.disease in in_set or d.probability >= SERIOUS_MIN_P)
               for d in report.diseases)


def build_prompt(case: CaseInput, report: DiagnosisReport) -> str:
    """De-identified: age, sex, month, symptoms, labs used; no names or record numbers ever enter the pipeline."""
    lines = ["Patient (de-identified):"]
    # the month as a name: "month 8" was read by 27B as the 8th month of pregnancy
    context = [f"age {case.age:g}" if case.age is not None else None, case.sex,
               f"seen in {calendar.month_name[case.month]} (season)" if case.month else None,
               f"ill for {case.days_of_illness:g} days" if case.days_of_illness is not None else None]
    lines.append("  " + (", ".join(c for c in context if c) or "no age/sex given"))
    present = sorted(report.findings.present)
    absent = sorted(report.findings.absent)
    lines.append("Present findings (id: meaning): " + ("; ".join(f"{s}: {SYMPTOM_LABELS.get(s, s)}" for s in present) or "none"))
    lines.append("Reported absent: " + ("; ".join(f"{s}: {SYMPTOM_LABELS.get(s, s)}" for s in absent) or "none"))
    used = [u for e in report.evidence if e.source == "labs_vitals" for u in e.used]
    if used:
        lines.append("Lab/vital evidence used: " + "; ".join(str(u.get("name") or u.get("code") or u) for u in used[:8]))
    outbreak = [u for e in report.evidence if e.source == "outbreak" for u in e.used]
    if outbreak:
        lines.append("Local outbreak signal in the patient's city (already applied to the probabilities): "
                     + "; ".join(f"{u['disease']} x{u['factor']:g}" for u in outbreak[:6]))
    lines.append("\nModel result (do not change):")
    for d in report.diseases[:TOP_K]:
        flags = "; ".join(RED_FLAGS.get(d.disease, []))
        lines.append(f"  {d.disease}: {d.label}, {d.probability:.0%}, urgency {URGENCY.get(d.disease, '?')}"
                     + (f", red flags: {flags}" if flags else ""))
    if report.answer_set:
        lines.append(f"  90% answer set: {', '.join(report.answer_set.diseases)}")
    lines.append(f"  status: {report.status.value}")
    lines.append("\nAll disease ids (for don't-miss): " + ", ".join(f"{d} ({URGENCY[d]})" for d in DISEASE_IDS))
    lines.append("\nAll finding ids: " + ", ".join(sorted(SYMPTOM_LABELS)))
    lines.append("\n" + ANSWER_FORMAT)
    return "\n".join(lines)


def check(data: dict, report: DiagnosisReport) -> tuple[dict, list[str]]:
    """Keeps only verifiable parts of the model's answer; returns (clean structure, what was dropped)."""
    dropped: list[str] = []
    shown = {d.disease for d in report.diseases[:TOP_K]}
    present, absent = report.findings.present, report.findings.absent
    clean = {"summary": str(data.get("summary", "")).strip()[:600], "diseases": [], "dont_miss": [], "tests": []}

    for item in data.get("diseases") or []:
        if not isinstance(item, dict) or item.get("id") not in shown:
            dropped.append(f"disease:{item.get('id') if isinstance(item, dict) else item}")
            continue
        supports, against = [], []
        for s in item.get("supports") or []:
            (supports.append(s) if s in present else dropped.append(f"supports:{s}"))
        for s in item.get("against") or []:
            # against = any real symptom id: a reported "no", a typical symptom not reported, or a present finding that
            # does not fit this disease (arm pain argues against GERD)
            (against.append(s) if s in SYMPTOM_LABELS else dropped.append(f"against:{s}"))
        clean["diseases"].append({"id": item["id"], "supports": supports, "against": against,
                                  "note": str(item.get("note", "")).strip()[:300]})

    for item in data.get("dont_miss") or []:
        did = item.get("id") if isinstance(item, dict) else item
        if did in DISEASE_LABELS:
            clean["dont_miss"].append({"id": did, "label": DISEASE_LABELS[did], "urgency": URGENCY[did],
                                       "reason": str(item.get("reason", "")).strip()[:300] if isinstance(item, dict) else ""})
        else:
            dropped.append(f"dont_miss:{did}")

    tests = data.get("tests") or []
    clean["tests"] = [str(t).strip()[:120] for t in tests if str(t).strip()][:MAX_TESTS] if isinstance(tests, list) else []
    return clean, dropped


def render(clean: dict) -> str:
    """Readable text built from the checked structure (labels from our lists, not the model's wording of ids)."""
    out = [clean["summary"]] if clean["summary"] else []
    for d in clean["diseases"]:
        line = f"{DISEASE_LABELS[d['id']]}:"
        if d["supports"]:
            line += " for: " + ", ".join(SYMPTOM_LABELS[s] for s in d["supports"]) + "."
        if d["against"]:
            line += " against: " + ", ".join(SYMPTOM_LABELS[s] for s in d["against"]) + "."
        if d["note"]:
            line += f" {d['note']}"
        out.append(line)
    if clean["dont_miss"]:
        out.append("Don't miss: " + "; ".join(f"{m['label']} ({m['reason']})" if m["reason"] else m["label"]
                                              for m in clean["dont_miss"]))
    if clean["tests"]:
        out.append("Suggested tests: " + ", ".join(clean["tests"]))
    return "\n".join(out)


class LLMReviewer:
    """Implements the pipeline's Reviewer with any LLMBackend (MedGemma 4B in the app, 27B for comparison)."""

    def __init__(self, backend: LLMBackend, max_tokens: int = 700) -> None:
        self.backend, self.max_tokens = backend, max_tokens

    def review(self, case: CaseInput, report: DiagnosisReport) -> Review | None:
        if not should_review(report):
            return None
        name = f"{self.backend.name}:{getattr(self.backend, 'model_id', '?')}"
        try:
            completion = self.backend.generate(SYSTEM, build_prompt(case, report), max_tokens=self.max_tokens)
        except BackendUnavailable as error:
            return Review(backend=name, text="", verified=False, details={"error": str(error)})
        data = parse_object(completion.text, keys=("summary", "diseases", "dont_miss", "tests"))
        if isinstance(data, dict) and len(data) == 1 and isinstance(next(iter(data.values())), dict):
            data = next(iter(data.values()))  # {"review": {...}}: the answer wrapped in one extra level
        if data is None:
            return Review(backend=name, text="", verified=False,
                          details={"error": "the model did not answer in the required format", "seconds": completion.seconds,
                                   "raw": completion.text})
        clean, dropped = check(data, report)
        empty = not (clean["summary"] or clean["diseases"] or clean["dont_miss"] or clean["tests"])
        return Review(backend=name, text=render(clean), dont_miss=clean["dont_miss"], verified=not dropped and not empty,
                      details={**clean, "dropped": dropped, "seconds": completion.seconds, "raw": completion.text,
                               **({"error": "the review was empty"} if empty else {})})
