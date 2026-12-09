"""Phase 7 step ①: StatPearls evidence for the diseases under review, from the literature RAG (rag/).

For each disease (the answer set, then the don't-miss ones) one search: "<disease>: history and physical, clinical
presentation, evaluation and diagnosis". The corrective retriever finds and grades passages (MedCPT cross-encoder)
and keeps only relevant or partly relevant ones; the disease's own StatPearls chapter is preferred. Each passage is cut to its most useful sentences, so a small model gets a
short prompt; the sentence checker later verifies claims against exactly the text the model saw.

Only disease names and symptom words are searched: nothing that identifies a patient. PubMed (outside the
library) is off by default, so a review needs no internet.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field

from ..data.diseases import DISEASE_LABELS
from ..data.vocabulary import SYMPTOM_LABELS
from ..schemas import DiagnosisReport

MAX_DISEASES = 4            # diseases searched per review (each search grades ~8 passages: ~4 s on the CPU)
DOCUMENTS_PER_DISEASE = 1
DOCUMENTS_LOOKED_AT = 5     # graded documents among which the disease's own chapter is preferred

# StatPearls chapter names for each disease. Searching with the patient's symptoms pulled in other chapters'
# differential-diagnosis sections (dengue -> "Chikungunya Fever", malaria -> "Dengue Fever"), so the search uses
# the disease name and section words, and a chapter whose title names the disease is preferred.
SEARCH_NAMES = {
    "dengue": ["dengue"], "malaria": ["malaria"], "typhoid": ["typhoid", "enteric fever"],
    "tuberculosis": ["tuberculosis"], "pneumonia": ["pneumonia"], "viral_hepatitis": ["hepatitis"],
    "uti": ["urinary tract infection", "cystitis", "pyelonephritis"], "gastroenteritis": ["gastroenteritis"],
    "common_cold": ["common cold", "upper respiratory"], "chickenpox": ["varicella", "chickenpox"],
    "asthma": ["asthma"], "gerd": ["gastroesophageal reflux", "reflux"], "peptic_ulcer": ["peptic ulcer"],
    "migraine": ["migraine"], "allergy": ["allergic rhinitis"], "influenza": ["influenza"],
    "bronchitis": ["bronchitis"], "pharyngitis": ["pharyngitis"], "sinusitis": ["sinusitis", "rhinosinusitis"],
    "anaemia": ["anemia"], "heart_attack": ["acute coronary syndrome", "myocardial infarction", "unstable angina"],
    "stable_angina": ["stable angina", "angina"], "copd": ["chronic obstructive pulmonary disease", "copd"],
    "otitis_media": ["otitis media"], "whooping_cough": ["pertussis"], "laryngitis": ["laryngitis"],
    "panic_attack": ["panic"], "anaphylaxis": ["anaphylaxis"], "fungal_infection": ["tinea", "dermatophyte", "fungal"],
    "diabetes": ["diabetes mellitus", "diabetes"],
}
# A chapter about one form or group ("Pediatric Asthma", "Abdominal Tuberculosis") is used only when the general
# chapter is not found. The library's general chapters are often called "<Disease> Overview" (Tuberculosis Overview,
# Malaria Overview), or just the disease name (Asthma).
SUBTYPE_TITLES = ("pediatric", "paediatric", "neonatal", "newborn", "congenital", "pregnancy", "abdominal", "ocular",
                  "cutaneous", "spinal", "skeletal", "renal", "genitourinary", "intestinal", "cerebral", "meningitis",
                  "extrapulmonary", "miliary", "cns", "latent", "relapsing", "in children", "in the elderly",
                  "occupational", "drug-resistant", "medications", "pathophysiology", "phenotypes", "overlap",
                  "status asthmaticus", "ems ")
PREFERRED_TITLES = {"tuberculosis": ("tuberculosis overview", "pulmonary tuberculosis"), "malaria": ("malaria overview",)}
OFF_TOPIC_TITLES = ("vaccine", "prevention", "prophylaxis", "nursing", "screening", "intervention",
                    "catheter", "surgery", "surgical", "anesthesia", "pharmacology")  # not the disease's own chapter
SENTENCES_PER_PASSAGE = 6   # enough for symptoms AND tests (4 cut test sentences)
FOCUS_WORDS = {"symptom", "symptoms", "sign", "signs", "present", "presents", "presentation", "diagnosis",
               "diagnosed", "test", "tests", "laboratory", "typical", "characteristic", "fever", "pain", "history",
               "examination", "rule", "differential", "suspect", "suspected", "confirm", "confirmed", "confirms",
               "antigen", "antibody", "culture", "smear", "serology", "count", "imaging", "ecg", "troponin",
               "warning", "severe", "complication", "complications"}


@dataclass
class Evidence:
    sources: list[dict] = field(default_factory=list)   # [{"n", "disease", "title", "url", "grade", "passages": [{"id","text"}]}]
    searched: list[dict] = field(default_factory=list)  # [{"disease", "query", "found"}]

    def for_prompt(self) -> str:
        lines = []
        for s in self.sources:
            text = " ".join(p["text"] for p in s["passages"])
            lines.append(f"[{s['n']}] {s['title']} (about {s['disease']}): {text}")
        return "\n".join(lines) or "(no evidence found)"


def _split_sentences(text: str) -> list[str]:
    from rag.chunking import split_sentences

    return split_sentences(text)


def focus(text: str, words: set[str], keep: int = SENTENCES_PER_PASSAGE) -> str:
    """The `keep` sentences sharing most words with the disease, the symptoms and diagnosis terms, in text order."""
    sentences = _split_sentences(text)
    if len(sentences) <= keep:
        return " ".join(sentences)

    def score(sentence: str) -> int:
        tokens = set(re.findall(r"[a-z]+", sentence.lower()))
        return len(tokens & words) * 2 + len(tokens & FOCUS_WORDS)

    best = sorted(range(len(sentences)), key=lambda i: score(sentences[i]), reverse=True)[:keep]
    return " ".join(sentences[i] for i in sorted(best))


def diseases_to_search(report: DiagnosisReport, dont_miss: list[dict], limit: int = MAX_DISEASES) -> list[str]:
    in_set = report.answer_set.diseases if report.answer_set else [d.disease for d in report.diseases[:2]]
    ordered = list(dict.fromkeys(list(in_set[:3]) + [d["id"] for d in dont_miss]))
    return ordered[:limit]


class EvidenceFinder:
    """`retriever` is a rag.corrective.CorrectiveRetriever (or anything with the same retrieve())."""

    def __init__(self, retriever, allow_external: bool = False) -> None:
        self.retriever, self.allow_external = retriever, allow_external

    def query_for(self, disease: str, name_index: int = 0) -> str:
        """The disease name and StatPearls section words; the symptoms only rank sentences later (see focus)."""
        names = SEARCH_NAMES.get(disease, [DISEASE_LABELS.get(disease, disease)])
        return f"{names[min(name_index, len(names) - 1)]}: history and physical, clinical presentation, evaluation and diagnosis"

    @staticmethod
    def is_own_chapter(disease: str, doc: dict) -> bool:
        title = str(doc.get("title", "")).lower()
        names = SEARCH_NAMES.get(disease, [DISEASE_LABELS.get(disease, disease).lower()])
        return any(n in title for n in names) and not any(w in title for w in OFF_TOPIC_TITLES)

    def search(self, disease: str) -> tuple[str, dict, list[dict]]:
        """Searches with the disease's first name; if its own chapter is not among the results, once more with the
        second name (chickenpox: "varicella" found the vaccine page, "chickenpox" the disease chapter)."""
        tries = min(2, len(SEARCH_NAMES.get(disease, [None])))
        for i in range(tries):
            query = self.query_for(disease, i)
            retrieval = self.retriever.retrieve(query, k=DOCUMENTS_LOOKED_AT, allow_external=self.allow_external)
            documents = self.own_chapter(disease, retrieval.get("documents", []))
            if (documents and self.is_own_chapter(disease, documents[0])) or i == tries - 1:
                return query, retrieval, documents
        return query, retrieval, documents

    @staticmethod
    def own_chapter(disease: str, documents: list[dict]) -> list[dict]:
        """Documents re-ordered: the disease's own chapter first (title names it, not a vaccine/prevention page),
        then the other relevant ones in their graded order."""
        names = SEARCH_NAMES.get(disease, [DISEASE_LABELS.get(disease, disease).lower()])

        def rank(doc: dict) -> tuple[int, int, int]:
            title = str(doc.get("title", "")).lower()
            named = any(n in title for n in names)
            own = 0 if EvidenceFinder.is_own_chapter(disease, doc) else 1 if named else 2
            preferred = any(p in title for p in PREFERRED_TITLES.get(disease, ())) or title.endswith(" overview")
            subtype = 0 if preferred else 1 if any(w in title for w in SUBTYPE_TITLES) else 0
            # among the disease's own chapters: the general one (no subgroup, fewest extra words) first
            return own, subtype, 0 if preferred else len(title.split())

        return sorted(documents, key=rank)  # stable: keeps the graded order inside each rank

    def find(self, report: DiagnosisReport, dont_miss: list[dict]) -> Evidence:
        evidence = Evidence()
        present = [s for s in sorted(report.findings.present) if s != "fever" or "fever_high" not in report.findings.present]
        for disease in diseases_to_search(report, dont_miss):
            query, retrieval, documents = self.search(disease)
            documents = documents[:DOCUMENTS_PER_DISEASE]
            evidence.searched.append({"disease": disease, "query": query, "found": len(documents),
                                      "action": retrieval.get("action"),
                                      "chapter": documents[0]["title"] if documents else None})
            words = set(re.findall(r"[a-z]+", (DISEASE_LABELS.get(disease, disease) + " "
                                               + " ".join(SYMPTOM_LABELS.get(s, s) for s in present)).lower()))
            for doc in documents:
                evidence.sources.append({
                    "n": len(evidence.sources) + 1, "disease": disease, "title": doc["title"], "url": doc.get("url"),
                    "source": doc.get("source"), "grade": doc.get("grade"),
                    "passages": [{"id": p["id"], "text": focus(p["text"], words)} for p in doc["passages"]],
                })
        return evidence
