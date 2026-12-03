"""Literature RAG, Phase 3: grading, the correct / ambiguous / incorrect decision, the PubMed fallback, query
rewriting, de-duplication and the /rag/retrieve endpoint.

A bag-of-words embedder, a rule-based grader and a scripted PubMed client stand in for MedCPT and NCBI, so these
tests never download a model or touch the network.
"""
import hashlib
import re
from datetime import date

import numpy as np
import pytest
from fastapi.testclient import TestClient

from rag import config
from rag.corrective import AMBIGUOUS, CORRECT, INCORRECT, CorrectiveRetriever, decide
from rag.grader import IRRELEVANT, PARTIAL, RELEVANT, grade_of
from rag.passages import Passage
from rag.query_rewrite import asks_for_recent_evidence, content_words, pubmed_ladder, scrub
from rag.retriever import Retriever

faiss = pytest.importorskip("faiss")
from rag.index import VectorIndex  # noqa: E402


class FakeEmbedder:
    dim = 64

    def _vector(self, text):
        v = np.zeros(self.dim, dtype=np.float32)
        for word in re.findall(r"[a-z]+", text.lower()):
            v[int(hashlib.md5(word.encode()).hexdigest(), 16) % self.dim] += 1.0
        norm = np.linalg.norm(v)
        return v / norm if norm else v

    def embed_queries(self, queries):
        return np.vstack([self._vector(q) for q in queries]).astype(np.float32)

    def embed_passages(self, pairs):
        return np.vstack([self._vector(f"{t} {x}") for t, x in pairs]).astype(np.float32)


class FakeGrader:
    """Scores a passage by the id of its document: {source_id: score}; anything else is irrelevant."""

    def __init__(self, scores):
        self.scores = scores
        self.calls = []

    def score(self, query, passages):
        self.calls.append([p.id for p in passages])
        return [self.scores.get(p.source_id, -5.0) for p in passages]


class FakePubMed:
    def __init__(self, results_per_search=(5,), fail=False):
        self.results = list(results_per_search)
        self.fail = fail
        self.terms = []

    def search_ids(self, term, limit):
        if self.fail:
            raise OSError("network down")
        self.terms.append(term)
        n = self.results[min(len(self.terms) - 1, len(self.results) - 1)]
        return [str(900 + i) for i in range(n)]

    def fetch_articles(self, pmids):
        return [{"pmid": p, "title": f"Trial {p}", "abstract": f"Dengue fluid trial number {p} found crystalloids work.",
                 "journal": "Lancet", "year": 2025} for p in pmids]


DENGUE = "Crystalloid fluids are given to dengue patients with warning signs, watching the haematocrit closely."
PASSAGES = [
    Passage("a#0", "statpearls", "a", "Dengue", DENGUE, meta={"authors": "A Khan"}),
    Passage("a#1", "statpearls", "a", "Dengue", "Dengue warning signs include abdominal pain and bleeding. " + DENGUE,
            meta={"authors": "A Khan"}),
    Passage("a#2", "statpearls", "a", "Dengue", "Dengue fluids and dengue warning signs again. " + DENGUE,
            meta={"authors": "A Khan"}),
    Passage("b#0", "statpearls", "b", "Malaria", "Artemisinin combination therapy treats falciparum malaria."),
    Passage("c#0", "statpearls", "c", "Pneumonia", "Community acquired pneumonia needs five days of antibiotics."),
]
QUESTION = "What fluids should be given in dengue with warning signs?"


@pytest.fixture()
def retriever(tmp_path):
    VectorIndex.build(PASSAGES, FakeEmbedder(), "unit", log=lambda *_: None).save(tmp_path / "unit")
    return Retriever("unit", tmp_path, embedder=FakeEmbedder())


def corrective(retriever, scores, pubmed=None):
    return CorrectiveRetriever(retriever, grader=FakeGrader(scores), pubmed=pubmed or FakePubMed())


# ---------------------------------------------------------------- grades and decision

def test_grades_follow_the_thresholds():
    assert grade_of(config.RELEVANT_SCORE) == RELEVANT
    assert grade_of(config.KEEP_SCORE) == PARTIAL
    assert grade_of(config.KEEP_SCORE - 0.01) == IRRELEVANT
    assert decide(config.RELEVANT_SCORE + 1) == CORRECT
    assert decide((config.RELEVANT_SCORE + config.KEEP_SCORE) / 2) == AMBIGUOUS
    assert decide(config.KEEP_SCORE - 1) == INCORRECT
    assert decide(None) == INCORRECT


# ---------------------------------------------------------------- de-duplication

def test_candidates_keep_at_most_two_passages_per_document(retriever):
    hits = retriever.candidates(QUESTION, n=5, max_per_document=2)
    ids = [h.passage.source_id for h in hits]
    assert ids.count("a") == 2 and len(hits) == 4


# ---------------------------------------------------------------- the pipeline

def test_correct_uses_the_library_only(retriever):
    pubmed = FakePubMed()
    result = corrective(retriever, {"a": 15.0}, pubmed).retrieve(QUESTION, k=5)
    assert result["action"] == CORRECT and result["answerable"] is True
    assert pubmed.terms == [] and result["pubmed"]["used"] is False
    assert [d["sourceId"] for d in result["documents"]] == ["a"]  # irrelevant b and c are dropped
    dengue = result["documents"][0]
    assert dengue["origin"] == "library" and dengue["grade"] == RELEVANT and dengue["authors"] == "A Khan"
    assert len(dengue["passages"]) == 2 and all(p["retrievalScore"] is not None for p in dengue["passages"])


def test_incorrect_drops_the_library_and_answers_from_pubmed(retriever):
    pubmed = FakePubMed(results_per_search=(5,))
    result = corrective(retriever, {"a": 1.0, "900": 12.0, "901": 9.0, "902": 2.0}, pubmed).retrieve(QUESTION)
    assert result["action"] == INCORRECT
    assert [d["sourceId"] for d in result["documents"]] == ["900", "901"]  # 902 is below the keep score
    assert all(d["origin"] == "pubmed" and d["url"].startswith("https://pubmed") for d in result["documents"])
    assert result["pubmed"]["used"] and result["pubmed"]["searches"][0]["results"] == 5
    assert "PubMed was searched instead" in result["reason"]


def test_ambiguous_merges_library_and_pubmed_by_relevance(retriever):
    result = corrective(retriever, {"a": 5.0, "900": 11.0}).retrieve(QUESTION)
    assert result["action"] == AMBIGUOUS
    assert [(d["sourceId"], d["origin"]) for d in result["documents"]] == [("900", "pubmed"), ("a", "library")]
    assert result["documents"][1]["grade"] == PARTIAL


def test_a_question_asking_for_recent_evidence_also_searches_pubmed(retriever):
    pubmed = FakePubMed()
    result = corrective(retriever, {"a": 15.0, "900": 10.0}, pubmed).retrieve("Latest evidence on fluids in dengue")
    assert result["action"] == CORRECT and result["recentEvidenceRequested"] is True
    assert pubmed.terms and {d["origin"] for d in result["documents"]} == {"library", "pubmed"}


def test_pubmed_can_be_switched_off(retriever):
    pubmed = FakePubMed()
    result = corrective(retriever, {"a": 1.0}, pubmed).retrieve(QUESTION, allow_external=False)
    assert pubmed.terms == [] and result["answerable"] is False
    assert "not allowed" in result["reason"]


def test_a_pubmed_failure_degrades_instead_of_failing(retriever):
    result = corrective(retriever, {"a": 5.0}, FakePubMed(fail=True)).retrieve(QUESTION)
    assert result["action"] == AMBIGUOUS and result["pubmed"]["error"] == "PubMed could not be reached."
    assert [d["sourceId"] for d in result["documents"]] == ["a"]


def test_partial_passages_are_listed_but_not_enough_to_answer(retriever):
    result = corrective(retriever, {"a": 5.0, "900": 4.0}).retrieve(QUESTION)
    assert result["answerable"] is False and len(result["documents"]) == 2
    assert all(d["grade"] == PARTIAL for d in result["documents"])
    assert "not enough to answer from" in result["reason"]


def test_nothing_relevant_anywhere_is_reported_as_unanswerable(retriever):
    result = corrective(retriever, {}).retrieve(QUESTION)
    assert result["answerable"] is False and result["documents"] == []
    assert "No passage was relevant enough" in result["reason"]


def test_the_search_is_relaxed_until_enough_results(retriever):
    pubmed = FakePubMed(results_per_search=(1, 6))
    result = corrective(retriever, {"900": 12.0}, pubmed).retrieve(QUESTION)
    steps = result["pubmed"]["searches"]
    assert [s["results"] for s in steps] == [1, 6] and len(pubmed.terms) == 2
    assert "review[pt]" in steps[0]["term"] and "review[pt]" not in steps[1]["term"]
    assert result["pubmed"]["articles"] == 6


def test_only_graded_candidates_are_scored(retriever):
    grader = FakeGrader({"a": 15.0})
    CorrectiveRetriever(retriever, grader=grader, pubmed=FakePubMed()).retrieve(QUESTION)
    assert len(grader.calls[0]) <= config.CANDIDATES_GRADED


# ---------------------------------------------------------------- query rewriting

def test_content_words_drop_question_words_and_keep_clinical_terms():
    assert content_words(QUESTION) == ["fluids", "dengue", "warning", "signs"]


def test_words_about_the_kind_of_answer_are_not_searched_for():
    assert content_words("Latest evidence on semaglutide for alcohol use disorder") == ["semaglutide", "alcohol", "disorder"]


def test_identifiers_are_removed_before_anything_leaves_the_engine():
    text = scrub("Patient MRN 4471923, seen 12/03/2026, mail ali@example.com: dengue fluids?")
    assert "4471923" not in text and "12/03/2026" not in text and "@" not in text
    assert "dengue fluids?" in text


def test_the_ladder_goes_from_strict_to_loose():
    steps = pubmed_ladder("What is the first-line treatment for falciparum malaria?", today=date(2026, 12, 3))
    assert [s.label for s in steps] == ["recent reviews and trials", "all articles", "key terms only"]
    assert "2017:3000[dp]" in steps[0].term and "review[pt]" in steps[0].term
    assert steps[2].term == "(falciparum AND malaria) AND hasabstract"


def test_a_question_without_searchable_words_has_no_ladder():
    assert pubmed_ladder("what is the?") == []


@pytest.mark.parametrize("question,expected", [
    ("Latest guideline for sepsis fluids", True),
    ("Trial results published in 2026 on tirzepatide", True),
    ("How is dengue treated?", False),
])
def test_recent_evidence_detection(question, expected):
    assert asks_for_recent_evidence(question) is expected


# ---------------------------------------------------------------- API

@pytest.fixture()
def client(retriever, tmp_path):
    import app as service
    from diagnosis_engine.predict import DiagnosisEngine
    from risk_engine.predict import RiskEngine

    service.app.state.engine = RiskEngine(tmp_path / "none")
    service.app.state.diagnosis = DiagnosisEngine(tmp_path / "none")
    service.app.state.rag = retriever
    service.app.state.corrective = corrective(retriever, {"a": 15.0})
    yield TestClient(service.app)
    del service.app.state.rag, service.app.state.corrective


def test_api_retrieve_returns_graded_documents(client):
    body = client.post("/rag/retrieve", json={"query": QUESTION, "k": 3}).json()
    assert body["action"] == CORRECT and body["documents"][0]["sourceId"] == "a"
    assert {"retrieveMs", "gradeLibraryMs", "totalMs"} <= set(body["timing"])


def test_api_retrieve_validates_and_reports_a_missing_library(client, tmp_path):
    import app as service

    assert client.post("/rag/retrieve", json={"query": "ab"}).status_code == 422
    assert client.post("/rag/retrieve", json={"query": QUESTION, "allowPubmed": "maybe"}).status_code == 422
    missing = Retriever("missing", tmp_path, embedder=FakeEmbedder())
    service.app.state.corrective = corrective(missing, {})
    assert client.post("/rag/retrieve", json={"query": QUESTION}).status_code == 503
