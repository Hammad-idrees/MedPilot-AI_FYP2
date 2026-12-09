"""Phase 7: the evidence-grounded review. Every sentence the doctor sees has a StatPearls source that supports it.

    ① evidence     StatPearls passages for the answer set + don't-miss diseases (llm/evidence.py)
    ② reviewer     MedGemma writes the review; every claim cites a source [n]
    ③ sceptic      MedGemma attacks it: what does not fit, what else could it be, what dangerous disease is missed
    ④ judge        (full mode, 27B) MedGemma weighs review and objections and writes the final review
                   (fast mode, 4B: the review and the verified objections are merged by rules, one call fewer)
    ⑤ verification every claim is checked against the passage it cites (NLI + numbers, rag/verify.py);
                   unsupported or contradicted sentences are removed; ids are checked against our lists

The probabilities are never changed. Our own don't-miss list (from data, dont_miss.py) is always shown, whatever
the model says. Only our own headings and the model's verified sentences reach the doctor.
"""
from __future__ import annotations

import json
import re

from ..data.diseases import DISEASE_LABELS, URGENCY
from ..data.vocabulary import SYMPTOM_LABELS
from ..schemas import CaseInput, DiagnosisReport, Review
from .base import BackendUnavailable, LLMBackend
from .evidence import Evidence, EvidenceFinder
from .json_out import parse_object
from .reviewer import LLMReviewer, build_prompt as case_prompt, should_review

FAST, FULL = "fast", "full"
MAX_TESTS = 5

# Claims must be general facts the source states ("STEMI typically presents with chest pressure radiating to the
# arm"), never sentences about this patient: a textbook cannot confirm "this patient has...", so the checker removed
# every such sentence (first real run: 0 of 8 kept in the chest case). The patient's fit goes in supports/against.
COMMON_RULES = (
    "Use ONLY the numbered evidence. Every claim is ONE short sentence that restates a general medical fact from the "
    "cited source, close to its wording (for example: \"Dengue typically presents with fever, headache and rash.\"). "
    "Never write about 'the patient' in a claim: put how the patient fits in \"supports\" and \"against\" as ids. "
    "Put the source numbers in \"cite\". Do not write numbers that are not in the source. Use ONLY the ids given. "
    "Be brief: never repeat an item, and keep to the limits in the answer format. "
    "The probabilities come from a validated model: never change them. Answer with JSON only."
)

REVIEWER_SYSTEM = "You are a senior physician reviewing a diagnosis program's result for a doctor in Pakistan. " + COMMON_RULES
SCEPTIC_SYSTEM = ("You are a sceptical senior physician. Find what is wrong or missing in a colleague's review: "
                  "findings that do not fit, a better alternative, a dangerous disease not ruled out, a missing test. "
                  + COMMON_RULES)
JUDGE_SYSTEM = ("You are the attending physician. Read the review and the sceptic's objections, keep what the "
                "evidence supports, and write the final review. " + COMMON_RULES)

# Limits in the format itself: MedGemma 4B otherwise looped (one objection 8+ times) until it ran out of tokens.
REVIEW_FORMAT = """Answer format (limits: at most 3 diseases, 2 claims each, 2 dont_miss, 3 tests; each sentence under
25 words; "against" holds FINDING ids only, never disease ids):
{"diseases": [{"id": "<disease id from the result>", "supports": ["<present finding id>"], "against": ["<finding id>"],
               "claims": [{"text": "one short sentence restating the source", "cite": [1]}]}],
 "dont_miss": [{"id": "<disease id>", "reason": "one short sentence from the source", "cite": [2]}],
 "tests": [{"name": "<test>", "why": "one short sentence from the source", "cite": [1]}]}"""

SCEPTIC_FORMAT = """Answer format (limits: at most 3 objections, 2 dont_miss, 2 tests; each sentence under 25 words; every
sentence a general fact from the source, e.g. "Stable angina typically occurs with exertion and resolves with rest."):
{"objections": [{"disease": "<disease id or null>", "text": "one short sentence restating the source", "cite": [1]}],
 "dont_miss": [{"id": "<disease id>", "reason": "one short sentence from the source", "cite": [2]}],
 "tests": [{"name": "<test>", "why": "one short sentence from the source", "cite": [1]}]}"""


def _program_dont_miss(items: list[dict]) -> str:
    if not items:
        return "none"
    return "; ".join(f"{d['id']} ({d['urgency']}; fits: {', '.join(d['fits']) or 'probability'})" for d in items)


def reviewer_prompt(case: CaseInput, report: DiagnosisReport, evidence: Evidence, dont_miss: list[dict]) -> str:
    return (f"{case_prompt(case, report).split('Answer format:')[0].strip()}\n\n"
            f"Program's don't-miss candidates (serious diseases that fit): {_program_dont_miss(dont_miss)}\n\n"
            f"Evidence:\n{evidence.for_prompt()}\n\n{REVIEW_FORMAT}")


def sceptic_prompt(case: CaseInput, report: DiagnosisReport, evidence: Evidence, review: dict) -> str:
    return (f"{case_prompt(case, report).split('Answer format:')[0].strip()}\n\n"
            f"Evidence:\n{evidence.for_prompt()}\n\nColleague's review:\n{json.dumps(review, ensure_ascii=False)}\n\n"
            f"{SCEPTIC_FORMAT}")


def judge_prompt(case: CaseInput, report: DiagnosisReport, evidence: Evidence, review: dict, objections: dict) -> str:
    return (f"{case_prompt(case, report).split('Answer format:')[0].strip()}\n\n"
            f"Evidence:\n{evidence.for_prompt()}\n\nReview:\n{json.dumps(review, ensure_ascii=False)}\n\n"
            f"Sceptic's objections:\n{json.dumps(objections, ensure_ascii=False)}\n\n{REVIEW_FORMAT}")


# ---------------------------------------------------------------- checking ids and citations

def _cites(item: dict, valid: set[int]) -> list[int]:
    raw = item.get("cite") or item.get("citations") or []
    raw = raw if isinstance(raw, list) else [raw]
    out = []
    for c in raw:
        try:
            n = int(str(c).strip("[] "))
        except ValueError:
            continue
        if n in valid:
            out.append(n)
    return list(dict.fromkeys(out))


MAX_CLAIM_WORDS = 45
MAX_CLAIMS_PER_DISEASE = 3
MAX_OBJECTIONS = 4


def _first_sentence(text: str) -> str:
    """A claim is one sentence: when the model pasted a whole passage, only its first sentence is kept."""
    from .evidence import _split_sentences

    sentences = _split_sentences(text)
    return sentences[0] if sentences else text


def _claim(text, cite: list[int], **where) -> dict | None:
    text = " ".join(str(text or "").split())
    text = re.sub(r"^\[?\d*\]?\s*[^:]{0,80}\(about [a-z_]+\):\s*", "", text)  # our evidence label, copied back
    if not text:
        return None
    if len(text.split()) > MAX_CLAIM_WORDS or text.count(". ") >= 1:
        text = _first_sentence(text)
    return {"text": text[:400], "citations": cite, **where}


def collect(data: dict, report: DiagnosisReport, evidence: Evidence, role: str) -> tuple[dict, list[dict], list[str]]:
    """Checks ids and citations in one role's answer. Returns (structure, claims to verify, dropped)."""
    valid = {s["n"] for s in evidence.sources}
    shown = {d.disease for d in report.diseases[:5]}
    present = report.findings.present
    dropped: list[str] = []
    claims: list[dict] = []
    out = {"diseases": [], "objections": [], "dont_miss": [], "tests": []}

    for item in data.get("diseases") or []:
        if not isinstance(item, dict) or item.get("id") not in shown:
            dropped.append(f"{role}:disease:{item.get('id') if isinstance(item, dict) else item}")
            continue
        if item["id"] in {d["id"] for d in out["diseases"]}:
            continue  # the same disease twice: keep the first
        supports = list(dict.fromkeys(s for s in item.get("supports") or [] if s in present))
        against = list(dict.fromkeys(s for s in item.get("against") or [] if s in SYMPTOM_LABELS and s not in supports))
        dropped += list(dict.fromkeys(f"{role}:finding:{s}" for s in (item.get("supports") or []) + (item.get("against") or [])
                                      if s not in supports and s not in against and s not in present))
        entry = {"id": item["id"], "supports": supports, "against": against}
        out["diseases"].append(entry)
        for c in (item.get("claims") or [])[:MAX_CLAIMS_PER_DISEASE]:
            claim = _claim(c.get("text") if isinstance(c, dict) else c, _cites(c, valid) if isinstance(c, dict) else [],
                           role=role, part="disease", disease=item["id"])
            if claim:
                claims.append(claim)

    for item in (data.get("objections") or [])[:MAX_OBJECTIONS * 3]:
        if not isinstance(item, dict):
            continue
        disease = item.get("disease") if item.get("disease") in DISEASE_LABELS else None
        claim = _claim(item.get("text"), _cites(item, valid), role=role, part="objection", disease=disease)
        if claim:
            claims.append(claim)

    for item in data.get("dont_miss") or []:
        did = item.get("id") if isinstance(item, dict) else item
        if did not in DISEASE_LABELS:
            dropped.append(f"{role}:dont_miss:{did}")
            continue
        out["dont_miss"].append(did)
        claim = _claim(item.get("reason") if isinstance(item, dict) else "", _cites(item, valid) if isinstance(item, dict) else [],
                       role=role, part="dont_miss", disease=did)
        if claim:
            claims.append(claim)

    for item in (data.get("tests") or [])[:MAX_TESTS * 2]:
        name = str(item.get("name") if isinstance(item, dict) else item).strip()[:120]
        if not name:
            continue
        out["tests"].append(name)
        why = item.get("why") if isinstance(item, dict) else ""
        claim = _claim(f"{name}: {why}" if why else "", _cites(item, valid) if isinstance(item, dict) else [],
                       role=role, part="test", test=name)
        if claim:
            claims.append(claim)
    seen, unique = set(), []
    for c in claims:  # a looping model repeats sentences: each is checked and shown once
        key = c["text"].lower()
        if key not in seen:
            seen.add(key)
            unique.append(c)
    objections = [c for c in unique if c["part"] == "objection"][:MAX_OBJECTIONS]
    unique = [c for c in unique if c["part"] != "objection" or c in objections]
    out["dont_miss"] = list(dict.fromkeys(out["dont_miss"]))
    out["tests"] = list(dict.fromkeys(out["tests"]))[:MAX_TESTS]
    return out, unique, dropped


def verify(claims: list[dict], evidence: Evidence, nli) -> list[dict]:
    from rag.verify import verify_claims

    verdicts = verify_claims(claims, evidence.sources, nli)
    return [{**c, "status": v["status"], "detail": v["detail"], "entailment": v["entailment"]} for c, v in zip(claims, verdicts)]


# ---------------------------------------------------------------- the reviewer

class EvidenceReviewer:
    """Reviewer → sceptic → (judge) → sentence verification. Falls back to the Phase 6 review without evidence when
    the literature library or the verifier cannot be used."""

    def __init__(self, backend: LLMBackend, finder: EvidenceFinder, nli, dont_miss=None, mode: str | None = None,
                 max_tokens: int = 900) -> None:
        self.backend, self.finder, self.nli, self.dont_miss_finder = backend, finder, nli, dont_miss
        size = str(getattr(backend, "size", ""))
        self.mode = mode or (FULL if size.startswith("27b") else FAST)
        self.max_tokens = max_tokens

    def _ask(self, system: str, prompt: str) -> tuple[dict | None, float]:
        completion = self.backend.generate(system, prompt, max_tokens=self.max_tokens)
        self._raw.append(completion.text)
        data = parse_object(completion.text, keys=("diseases", "objections", "dont_miss", "tests"))
        if isinstance(data, dict) and len(data) == 1 and isinstance(next(iter(data.values())), dict):
            data = next(iter(data.values()))
        return data, completion.seconds

    def review(self, case: CaseInput, report: DiagnosisReport) -> Review | None:
        if not should_review(report):
            return None
        name = f"{self.backend.name}:{getattr(self.backend, 'model_id', '?')}:{self.mode}"
        self._raw: list[str] = []   # the model's answers, kept for the audit
        rule_dont_miss = self.dont_miss_finder.find(report) if self.dont_miss_finder else []
        try:
            evidence = self.finder.find(report, rule_dont_miss)
        except Exception as error:  # library not built, RAG dependencies missing: the Phase 6 review instead
            return self._fallback(case, report, rule_dont_miss, f"evidence search unavailable: {error}")
        if not evidence.sources:
            return self._fallback(case, report, rule_dont_miss, "no relevant StatPearls evidence was found")

        seconds: dict[str, float] = {}
        try:
            review, seconds["reviewer"] = self._ask(REVIEWER_SYSTEM, reviewer_prompt(case, report, evidence, rule_dont_miss))
            if review is None:
                return self._fallback(case, report, rule_dont_miss, "the reviewer did not answer in the required format")
            objections, seconds["sceptic"] = self._ask(SCEPTIC_SYSTEM, sceptic_prompt(case, report, evidence, review))
            final = None
            if self.mode == FULL and objections is not None:
                final, seconds["judge"] = self._ask(JUDGE_SYSTEM, judge_prompt(case, report, evidence, review, objections))
        except BackendUnavailable as error:
            return Review(backend=name, text="", verified=False, dont_miss=rule_dont_miss, details={"error": str(error)})

        if final is not None:  # full mode: the judge's review is the final one
            structure, claims, dropped = collect(final, report, evidence, "judge")
            if objections:  # the sceptic's objections are still shown (checked like every sentence) as the second opinion
                _, c2, d2 = collect(objections, report, evidence, "sceptic")
                known = {c["text"].lower() for c in claims}
                claims += [c for c in c2 if c["part"] == "objection" and c["text"].lower() not in known]
                dropped += d2
        else:                  # fast mode (or the judge failed): review + objections merged by rules
            structure, claims, dropped = collect(review, report, evidence, "reviewer")
            if objections:
                s2, c2, d2 = collect(objections, report, evidence, "sceptic")
                claims += c2
                dropped += d2
                structure["dont_miss"] = list(dict.fromkeys(structure["dont_miss"] + s2["dont_miss"]))
                structure["tests"] = list(dict.fromkeys(structure["tests"] + s2["tests"]))

        try:
            checked = verify(claims, evidence, self.nli)
        except Exception as error:  # the NLI model cannot load: nothing unverified is shown
            return self._fallback(case, report, rule_dont_miss, f"sentence verification unavailable: {error}")
        return self._assemble(name, report, evidence, structure, checked, dropped, rule_dont_miss, seconds)

    def _fallback(self, case, report, rule_dont_miss, reason: str) -> Review | None:
        review = LLMReviewer(self.backend).review(case, report)
        if review is None:
            return None
        review.dont_miss = rule_dont_miss + [m for m in review.dont_miss if m["id"] not in {d["id"] for d in rule_dont_miss}]
        review.details = {**review.details, "evidence": False, "fallback_reason": reason}
        return review

    def _assemble(self, name, report, evidence, structure, checked, dropped, rule_dont_miss, seconds) -> Review:
        kept = [c for c in checked if c["status"] == "supported"]
        counts = {status: sum(c["status"] == status for c in checked)
                  for status in ("supported", "unsupported", "contradicted", "uncited")}
        used = sorted({n for c in kept for n in c["citations"]})
        citations = [{"n": s["n"], "title": s["title"], "url": s["url"], "disease": s["disease"]}
                     for s in evidence.sources if s["n"] in used]

        rule_dont_miss = [dict(m) for m in rule_dont_miss]
        for m in rule_dont_miss:  # a verified sentence about one of our own flags is shown with it
            reason = next((c for c in kept if c["part"] in ("dont_miss", "disease", "objection") and c.get("disease") == m["id"]), None)
            if reason and m["id"] not in {d.disease for d in report.diseases[:5]
                                          if any(c.get("disease") == d.disease and c["part"] == "disease" for c in kept)}:
                m["reason"], m["citations"] = reason["text"], reason["citations"]
        llm_dont_miss = []
        for did in structure["dont_miss"]:
            reasons = [c for c in kept if c["part"] == "dont_miss" and c.get("disease") == did]
            if did in {d["id"] for d in rule_dont_miss} or did == report.diseases[0].disease:
                continue
            if reasons:  # a model don't-miss is shown only with a supported reason
                llm_dont_miss.append({"id": did, "label": DISEASE_LABELS[did], "urgency": URGENCY[did],
                                      "reason": reasons[0]["text"], "citations": reasons[0]["citations"], "source": "llm"})
        supported_tests = list(dict.fromkeys(c["test"] for c in kept if c["part"] == "test"))
        details = {"mode": self.mode, "evidence": True, "searched": evidence.searched, "diseases": structure["diseases"],
                   "claims": checked, "counts": counts, "dropped": dropped, "tests_supported": supported_tests,
                   "tests_unsupported": [t for t in structure["tests"] if t not in supported_tests],
                   "seconds": seconds, "raw": list(self._raw)}
        return Review(backend=name, text=render(report, kept, rule_dont_miss, llm_dont_miss, structure["diseases"]),
                      citations=citations, dont_miss=rule_dont_miss + llm_dont_miss,
                      verified=bool(kept) and counts["contradicted"] == 0, details=details)


def _cite(c: dict) -> str:
    return "".join(f"[{n}]" for n in c["citations"])


def render(report, kept, rule_dont_miss, llm_dont_miss, fit: list[dict] | None = None) -> str:
    """Only our headings, the checked symptom ids (as our labels) and verified sentences (each with its sources)."""
    out = []
    fit_by_disease = {f["id"]: f for f in fit or []}
    for d in report.diseases[:5]:
        lines = [f"{c['text']} {_cite(c)}" for c in kept if c["part"] == "disease" and c.get("disease") == d.disease]
        f = fit_by_disease.get(d.disease, {})
        parts = []
        if f.get("supports"):
            parts.append("fits: " + ", ".join(SYMPTOM_LABELS[s] for s in f["supports"]) + ".")
        if f.get("against"):
            parts.append("against: " + ", ".join(SYMPTOM_LABELS[s] for s in f["against"]) + ".")
        if lines or parts:
            out.append(f"{d.label} ({d.probability:.0%}): " + " ".join(parts + lines))
    objections = [f"{c['text']} {_cite(c)}" for c in kept if c["part"] == "objection"]
    if objections:
        out.append("Second opinion: " + " ".join(objections))
    if rule_dont_miss or llm_dont_miss:
        items = [f"{m['label']} ({m['urgency']}" + (f"; fits: {', '.join(m['fits'])}" if m.get("fits") else "")
                 + (f"; ask about {m['ask_about']['label'].lower()}" if m.get("ask_about") else "") + ")"
                 + (f": {m['reason']} {''.join(f'[{n}]' for n in m['citations'])}" if m.get("reason") else "")
                 for m in rule_dont_miss]
        items += [f"{m['label']}: {m['reason']} {''.join(f'[{n}]' for n in m['citations'])}" for m in llm_dont_miss]
        out.append("Don't miss: " + "; ".join(items))
    test_lines = [f"{c['text']} {_cite(c)}" for c in kept if c["part"] == "test"]
    if test_lines:
        out.append("Tests: " + " ".join(test_lines))
    return "\n".join(out)
