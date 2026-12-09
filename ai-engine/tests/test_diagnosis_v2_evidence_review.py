"""Phase 7: evidence-grounded review (don't-miss from data, StatPearls evidence, reviewer/sceptic/judge, sentence
verification). Fake model, fake library and fake NLI: no Modal, no downloads, no cost."""
from __future__ import annotations

import json

import numpy as np

from diagnosis_v2.data.vocabulary import SYMPTOM_LABELS
from diagnosis_v2.dont_miss import DontMissFinder
from diagnosis_v2.llm.base import BackendUnavailable, Completion
from diagnosis_v2.llm.evidence import EvidenceFinder, focus
from diagnosis_v2.llm.evidence_review import (FAST, FULL, JUDGE_SYSTEM, REVIEWER_SYSTEM, SCEPTIC_SYSTEM,
                                              EvidenceReviewer)
from diagnosis_v2.questioning import SymptomTable
from diagnosis_v2.schemas import AnswerSet, CaseInput, DiagnosisReport, DiseaseResult, Finding, Findings, Status

DENGUE_TEXT = ("Dengue presents with high fever, severe headache, retro-orbital pain and a rash. "
               "Joint and muscle pain are common. A falling platelet count supports the diagnosis. "
               "The NS1 antigen test confirms early infection. Warning signs include abdominal pain and bleeding.")
MALARIA_TEXT = ("Malaria causes cyclical fever with chills and sweating. "
                "Diagnosis is by blood smear or rapid diagnostic test. Severe malaria can cause confusion and seizures.")


def finding(sid, present=True, source="text"):
    return Finding(id=sid, label=SYMPTOM_LABELS[sid], present=present, source=source)


def report(status=Status.UNCERTAIN):
    findings = Findings(items=[finding("fever_high"), finding("fever"), finding("skin_rash"), finding("joint_pain")])
    diseases = [DiseaseResult("dengue", "Dengue fever", 0.6), DiseaseResult("chickenpox", "Chickenpox", 0.25),
                DiseaseResult("malaria", "Malaria", 0.1), DiseaseResult("heart_attack", "Heart attack", 0.001)]
    return DiagnosisReport(status=status, diseases=diseases, findings=findings,
                           answer_set=AnswerSet(diseases=["dengue", "chickenpox"], coverage=0.9, method="lac"))


class FakeRetriever:
    def __init__(self):
        self.calls = []

    def retrieve(self, query, k=5, allow_external=True):
        self.calls.append((query, allow_external))
        q = query.lower()
        text = MALARIA_TEXT if "malaria" in q else DENGUE_TEXT if "dengue" in q else ""
        if not text:
            return {"documents": [], "action": "incorrect"}
        title = "Malaria" if "malaria" in q else "Dengue Fever"
        return {"action": "correct", "documents": [{"title": title, "url": f"https://x/{title}", "source": "statpearls",
                                                    "grade": "relevant", "passages": [{"id": f"{title}#0", "text": text}]}]}


class FakeNLI:
    """Entailed when every content word of the claim is in the passage; contradicted when the claim says 'never'."""

    def predict(self, pairs):
        out = []
        for premise, claim in pairs:
            words = [w.strip(".,:[]()").lower() for w in claim.split() if len(w.strip(".,:[]()")) > 3]
            supported = all(w in premise.lower() for w in words)
            out.append({"entailment": 0.95 if supported else 0.1, "contradiction": 0.9 if "never" in claim.lower() else 0.05})
        return out


REVIEW = {"diseases": [{"id": "dengue", "supports": ["skin_rash", "fever_high", "headache"], "against": [],
                        "claims": [{"text": "Dengue presents with high fever and a rash.", "cite": [1]},
                                   {"text": "Dengue is spread by mosquitoes in winter.", "cite": [1]},     # not in source
                                   {"text": "Dengue never causes joint pain.", "cite": [1]}]},              # contradicted
                       {"id": "covid", "supports": [], "claims": []}],                                    # invented id
          "dont_miss": [{"id": "malaria", "reason": "Severe malaria can cause confusion and seizures.", "cite": [2]},
                        {"id": "ebola", "reason": "x", "cite": [1]}],
          "tests": [{"name": "NS1 antigen", "why": "The NS1 antigen test confirms early infection.", "cite": [1]},
                    {"name": "Widal", "why": "Widal confirms dengue.", "cite": [1]}]}
SCEPTIC = {"objections": [{"disease": "dengue", "text": "Warning signs include abdominal pain and bleeding.", "cite": [1]},
                          {"disease": None, "text": "Platelets fall in 7 days.", "cite": [1]}],                  # number not in source
           "dont_miss": [], "tests": [{"name": "Blood smear", "why": "Diagnosis is by blood smear.", "cite": [2]}]}
JUDGE = {"diseases": [{"id": "dengue", "supports": ["skin_rash"], "against": [],
                       "claims": [{"text": "A falling platelet count supports the diagnosis.", "cite": [1]}]}],
         "dont_miss": [], "tests": [{"name": "Platelet count", "why": "A falling platelet count supports the diagnosis.", "cite": [1]}]}


class RoleBackend:
    name = "fake"
    model_id = "fake-model"

    def __init__(self, size="4b", fail=False):
        self.size, self.fail, self.roles = size, fail, []

    def generate(self, system, prompt, max_tokens=512, temperature=0.0):
        if self.fail:
            raise BackendUnavailable("offline")
        role = {REVIEWER_SYSTEM: "reviewer", SCEPTIC_SYSTEM: "sceptic", JUDGE_SYSTEM: "judge"}.get(system, "phase6")
        self.roles.append(role)
        answer = {"reviewer": REVIEW, "sceptic": SCEPTIC, "judge": JUDGE,
                  "phase6": {"summary": "ok", "diseases": [], "dont_miss": [], "tests": ["CBC"]}}[role]
        return Completion(text="```json\n" + json.dumps(answer) + "\n```", backend="fake", model="fake", seconds=0.1)


def table():
    diseases = ["dengue", "chickenpox", "malaria", "heart_attack", "migraine"]
    symptoms = ["fever_high", "fever", "skin_rash", "joint_pain", "chills", "chest_pain"]
    freq = np.array([[0.9, 1.0, 0.6, 0.7, 0.3, 0.0],
                     [0.5, 0.8, 0.95, 0.1, 0.1, 0.0],
                     [0.8, 1.0, 0.05, 0.4, 0.9, 0.0],
                     [0.0, 0.0, 0.0, 0.0, 0.0, 0.95],
                     [0.0, 0.0, 0.0, 0.0, 0.0, 0.0]])
    return SymptomTable(freq=freq, diseases=diseases, symptoms=symptoms)


def reviewer(size="4b", mode=None, retriever=None, fail=False):
    backend = RoleBackend(size, fail)
    return EvidenceReviewer(backend, EvidenceFinder(retriever or FakeRetriever()), FakeNLI(),
                            dont_miss=DontMissFinder(table()), mode=mode), backend


# ---------------------------------------------------------------- don't-miss from data

def test_dont_miss_flags_serious_fitting_diseases_with_a_rule_out_question():
    flags = DontMissFinder(table()).find(report())
    ids = [f["id"] for f in flags]
    assert "malaria" in ids and "dengue" not in ids         # top disease excluded
    assert "heart_attack" not in ids                        # serious but neither probable nor fitting
    assert "chickenpox" not in ids                          # routine, not serious
    malaria = flags[ids.index("malaria")]
    assert malaria["ask_about"]["id"] == "chills"           # common in malaria, rarer in dengue
    assert "High fever" in " ".join(malaria["fits"]) or malaria["fits"]


# ---------------------------------------------------------------- evidence

def test_focus_keeps_the_most_relevant_sentences_in_order():
    text = DENGUE_TEXT + " The virus has four serotypes. Vaccines exist in some countries."
    kept = focus(text, {"platelet", "rash", "dengue"}, keep=2)
    assert "rash" in kept and "platelet" in kept and "serotypes" not in kept


def test_evidence_search_is_local_and_numbered():
    retriever = FakeRetriever()
    evidence = EvidenceFinder(retriever).find(report(), [{"id": "malaria"}])
    assert [s["n"] for s in evidence.sources] == [1, 2]
    assert [s["disease"] for s in evidence.sources] == ["dengue", "malaria"]
    assert all(allow is False for _, allow in retriever.calls)     # no PubMed unless allowed
    assert retriever.calls[0][0].startswith("dengue:") and "rash" not in retriever.calls[0][0]  # disease name only


def test_the_diseases_own_chapter_is_preferred():
    docs = [{"title": "Chikungunya Fever"}, {"title": "Typhoid Vaccine"}, {"title": "Typhoid Fever"}]
    assert EvidenceFinder.own_chapter("typhoid", docs)[0]["title"] == "Typhoid Fever"
    assert EvidenceFinder.own_chapter("dengue", docs)[0]["title"] == "Chikungunya Fever"   # nothing better: graded order


def test_the_general_chapter_beats_a_subgroup_chapter():
    asthma = [{"title": "Pediatric Asthma"}, {"title": "Asthma"}, {"title": "Occupational Asthma"}]
    assert EvidenceFinder.own_chapter("asthma", asthma)[0]["title"] == "Asthma"
    tb = [{"title": "Abdominal Tuberculosis"}, {"title": "Tuberculosis Screening"}, {"title": "Pulmonary Tuberculosis"}]
    assert EvidenceFinder.own_chapter("tuberculosis", tb)[0]["title"] == "Pulmonary Tuberculosis"
    only_sub = [{"title": "Pediatric Asthma"}, {"title": "Chikungunya Fever"}]
    assert EvidenceFinder.own_chapter("asthma", only_sub)[0]["title"] == "Pediatric Asthma"    # still better than nothing


# ---------------------------------------------------------------- the review

def test_fast_review_keeps_only_supported_sentences():
    r, backend = reviewer()
    review = r.review(CaseInput(symptoms=["x"], age=25, month=8), report())
    assert backend.roles == ["reviewer", "sceptic"] and review.details["mode"] == FAST
    kept = [c["text"] for c in review.details["claims"] if c["status"] == "supported"]
    assert "Dengue presents with high fever and a rash." in kept
    assert "Warning signs include abdominal pain and bleeding." in kept               # sceptic's verified objection
    statuses = {c["text"]: c["status"] for c in review.details["claims"]}
    assert statuses["Dengue is spread by mosquitoes in winter."] == "unsupported"
    assert statuses["Dengue never causes joint pain."] == "contradicted"
    assert statuses["Platelets fall in 7 days."] == "unsupported"                      # number not in the source
    assert "winter" not in review.text and "never" not in review.text and "7 days" not in review.text
    assert "[1]" in review.text and {c["n"] for c in review.citations} <= {1, 2}
    assert "fits: Skin rash, High fever." in review.text and "Headache" not in review.text   # checked ids, our labels
    assert len(review.details["raw"]) == 2
    assert any(d.startswith("reviewer:disease:covid") for d in review.details["dropped"])
    assert any(d.startswith("reviewer:dont_miss:ebola") for d in review.details["dropped"])
    assert review.details["tests_supported"] == ["NS1 antigen", "Blood smear"]
    assert "Widal" in review.details["tests_unsupported"]
    assert not review.verified                                                         # one claim was contradicted


def test_dont_miss_from_data_is_always_shown():
    r, _ = reviewer()
    review = r.review(CaseInput(symptoms=["x"]), report())
    sources = {m["id"]: m["source"] for m in review.dont_miss}
    assert sources.get("malaria") == "data"                     # our own flag wins over the model's duplicate
    assert "Don't miss: Malaria" in review.text and "ask about chills" in review.text
    assert "Severe malaria can cause confusion and seizures. [2]" in review.text   # verified reason shown with our flag


def test_repeats_copied_labels_and_pasted_passages_are_cleaned():
    from diagnosis_v2.llm.evidence import Evidence
    from diagnosis_v2.llm.evidence_review import collect

    ev = Evidence(sources=[{"n": 1, "disease": "dengue", "title": "Dengue Fever", "url": None,
                            "passages": [{"id": "d#0", "text": DENGUE_TEXT}]}])
    loop = {"objections": [{"disease": "malaria", "text": "Malaria causes fever.", "cite": [1]}] * 8,
            "diseases": [{"id": "dengue", "supports": ["skin_rash"], "against": ["gerd", "gerd"],
                          "claims": [{"text": "[1] Dengue Fever (about dengue): Dengue presents with high fever. "
                                              "Joint pain is common. More text follows here.", "cite": [1]}]}]}
    out, claims, dropped = collect(loop, report(), ev, "reviewer")
    texts = [c["text"] for c in claims]
    assert texts.count("Malaria causes fever.") == 1                       # a looping model's repeats, once
    assert "Dengue presents with high fever." in texts                     # label stripped, first sentence only
    assert out["diseases"][0]["against"] == [] and dropped.count("reviewer:finding:gerd") == 1   # disease id is not a finding


def test_full_mode_uses_the_judge():
    r, backend = reviewer(size="27b")
    review = r.review(CaseInput(symptoms=["x"]), report())
    assert backend.roles == ["reviewer", "sceptic", "judge"] and review.details["mode"] == FULL
    kept = [c["text"] for c in review.details["claims"] if c["status"] == "supported"]
    assert kept and {c["role"] for c in review.details["claims"]} == {"judge", "sceptic"}
    # the judge writes the review; the sceptic's objections are still checked and shown as the second opinion
    assert all(c["part"] == "objection" for c in review.details["claims"] if c["role"] == "sceptic")
    assert "Second opinion: Warning signs include abdominal pain and bleeding. [1]" in review.text
    assert "7 days" not in review.text                                       # the unsupported objection is removed
    assert review.verified and "A falling platelet count supports the diagnosis. [1]" in review.text


def test_falls_back_to_phase6_review_without_evidence():
    class Broken:
        def retrieve(self, *a, **k):
            raise RuntimeError("library not built")

    r, backend = reviewer(retriever=Broken())
    review = r.review(CaseInput(symptoms=["x"]), report())
    assert backend.roles == ["phase6"] and review.details["evidence"] is False
    assert "library not built" in review.details["fallback_reason"]
    assert any(m["id"] == "malaria" for m in review.dont_miss)       # our don't-miss still shown


def test_no_review_when_confident_and_safe_when_offline():
    r, backend = reviewer()
    assert r.review(CaseInput(symptoms=["x"]), report(Status.CONFIDENT)) is None and backend.roles == []
    r, _ = reviewer(fail=True)
    review = r.review(CaseInput(symptoms=["x"]), report())
    assert review.text == "" and not review.verified and review.details["error"] == "offline"
