"""Corrective retrieval: retrieve, grade, and correct when the library is not good enough.

    question
      -> library: 24 nearest passages (bi-encoder), at most 2 per document, the best 8 graded (cross-encoder)
      -> decision on the best grade
           correct    (best >= RELEVANT_SCORE)  the library answers it
           ambiguous  (KEEP <= best < RELEVANT) the library partly answers it: PubMed is searched as well
           incorrect  (best < KEEP_SCORE)       the library does not answer it: its passages are dropped, PubMed only
         a question asking for recent evidence ("latest", "2026", ...) searches PubMed whatever the decision
      -> PubMed: a rewritten query (rag/query_rewrite.py), relaxed until enough results, abstracts graded the same way
      -> every passage scoring below KEEP_SCORE is dropped; the rest are grouped by document, best first

The scheme follows Corrective RAG (Yan et al., 2024, arXiv:2401.15884): a retrieval evaluator grades what was
found, and a bad grade triggers an outside search instead of passing weak passages to the answer. Here the
evaluator is the MedCPT cross-encoder and the outside search is PubMed. When nothing passes, the result says so
(`answerable: false`), so the answer stage (Phase 4) can decline instead of guessing.
"""
from __future__ import annotations

import logging
import time
from dataclasses import dataclass
from typing import Sequence

from . import config
from .grader import RELEVANT, Grader, MedCPTCrossEncoder, grade_of
from .passages import Passage
from .query_rewrite import asks_for_recent_evidence, pubmed_ladder
from .retriever import Retriever
from .sources.pubmed import PubMedClient, articles_to_passages

logger = logging.getLogger("medpilot.rag")

CORRECT, AMBIGUOUS, INCORRECT = "correct", "ambiguous", "incorrect"
LIBRARY, PUBMED = "library", "pubmed"


@dataclass
class GradedPassage:
    passage: Passage
    score: float                        # cross-encoder relevance
    origin: str                         # LIBRARY or PUBMED
    retrieval_score: float | None = None  # bi-encoder score, library passages only

    @property
    def grade(self) -> str:
        return grade_of(self.score)


def _ms(seconds: float) -> float:
    return round(seconds * 1000, 1)


def decide(best: float | None) -> str:
    if best is not None and best >= config.RELEVANT_SCORE:
        return CORRECT
    if best is not None and best >= config.KEEP_SCORE:
        return AMBIGUOUS
    return INCORRECT


def group_by_document(graded: Sequence[GradedPassage], k: int) -> list[dict]:
    """One entry per document (StatPearls chapter or PubMed article), best first, with its best passages."""
    documents: dict[tuple, dict] = {}
    for g in sorted(graded, key=lambda g: g.score, reverse=True):
        p = g.passage
        key = (p.source, p.source_id)
        doc = documents.get(key)
        if doc is None:
            if len(documents) == k:
                continue
            doc = documents[key] = {
                "source": p.source, "sourceId": p.source_id, "title": p.title, "url": p.url, "year": p.year,
                "origin": g.origin, "authors": p.meta.get("authors"), "journal": p.meta.get("journal"),
                "licence": p.meta.get("licence"), "bestScore": round(g.score, 2), "grade": g.grade, "passages": [],
            }
        if len(doc["passages"]) < config.MAX_PASSAGES_PER_DOCUMENT:
            doc["passages"].append({
                "id": p.id, "section": p.section, "text": p.text, "score": round(g.score, 2), "grade": g.grade,
                "retrievalScore": None if g.retrieval_score is None else round(g.retrieval_score, 2),
            })
    return list(documents.values())


class CorrectiveRetriever:
    def __init__(self, retriever: Retriever, grader: Grader | None = None, pubmed: PubMedClient | None = None) -> None:
        self.retriever = retriever
        self.grader = grader or MedCPTCrossEncoder()
        self.pubmed = pubmed or PubMedClient()

    # ---- the outside search
    def _search_pubmed(self, question: str) -> tuple[list[Passage], dict]:
        info: dict = {"used": True, "searches": [], "articles": 0, "error": None}
        steps = pubmed_ladder(question)
        if not steps:
            info["error"] = "The question has no searchable words."
            return [], info
        chosen: list[str] = []
        for step in steps:
            ids = self.pubmed.search_ids(step.term, config.PUBMED_ARTICLES)
            info["searches"].append({"step": step.label, "term": step.term, "results": len(ids)})
            if len(ids) > len(chosen):
                chosen = ids
            if len(ids) >= config.PUBMED_MIN_RESULTS:
                break
        if not chosen:
            return [], info
        articles = self.pubmed.fetch_articles(chosen)
        info["articles"] = len(articles)
        passages, per_article = [], {}
        for passage in articles_to_passages(articles):  # in PubMed relevance order
            if per_article.get(passage.source_id, 0) < config.MAX_PASSAGES_PER_DOCUMENT:
                per_article[passage.source_id] = per_article.get(passage.source_id, 0) + 1
                passages.append(passage)
        return passages[:config.PUBMED_GRADED], info

    # ---- the pipeline
    def retrieve(self, query: str, k: int = config.DEFAULT_TOP_K, allow_external: bool = True) -> dict:
        query = self.retriever.normalise(query)
        k = max(1, min(int(k), config.MAX_TOP_K))
        timing: dict = {}
        started = time.perf_counter()

        hits = self.retriever.candidates(query)[:config.CANDIDATES_GRADED]
        timing["retrieveMs"] = _ms(time.perf_counter() - started)

        mark = time.perf_counter()
        scores = self.grader.score(query, [h.passage for h in hits])
        library = [GradedPassage(h.passage, s, LIBRARY, h.score) for h, s in zip(hits, scores)]
        timing["gradeLibraryMs"] = _ms(time.perf_counter() - mark)

        best = max(scores) if scores else None
        action = decide(best)
        recent = asks_for_recent_evidence(query)
        kept = [g for g in library if g.score >= config.KEEP_SCORE]  # empty when the action is "incorrect"

        pubmed_info: dict = {"used": False, "searches": [], "articles": 0, "error": None}
        pubmed_graded: list[GradedPassage] = []
        if action != CORRECT or recent:
            if not allow_external:
                pubmed_info["error"] = "PubMed search was not allowed for this request."
            else:
                mark = time.perf_counter()
                try:
                    passages, pubmed_info = self._search_pubmed(query)
                except Exception as error:  # network or NCBI trouble: answer from the library rather than fail
                    logger.warning("PubMed fallback failed: %s", error)
                    passages, pubmed_info = [], {"used": True, "searches": pubmed_info["searches"], "articles": 0,
                                                 "error": "PubMed could not be reached."}
                timing["pubmedMs"] = _ms(time.perf_counter() - mark)
                mark = time.perf_counter()
                pubmed_scores = self.grader.score(query, passages)
                pubmed_graded = [GradedPassage(p, s, PUBMED) for p, s in zip(passages, pubmed_scores)]
                timing["gradePubmedMs"] = _ms(time.perf_counter() - mark)
                kept += [g for g in pubmed_graded if g.score >= config.KEEP_SCORE]

        documents = group_by_document(kept, k)
        # answering needs at least one passage graded relevant; partial ones are context, never enough on their own
        answerable = any(g.grade == RELEVANT for g in kept)
        timing["totalMs"] = _ms(time.perf_counter() - started)
        return {
            "query": query,
            "library": self.retriever.library,
            "action": action,
            "recentEvidenceRequested": recent,
            "answerable": answerable,
            "reason": _reason(action, best, recent, pubmed_info, answerable, bool(documents)),
            "thresholds": {"relevant": config.RELEVANT_SCORE, "keep": config.KEEP_SCORE},
            "graded": {
                "library": [{"id": g.passage.id, "score": round(g.score, 2), "grade": g.grade} for g in library],
                "pubmed": [{"id": g.passage.id, "score": round(g.score, 2), "grade": g.grade} for g in pubmed_graded],
            },
            "pubmed": pubmed_info,
            "documents": documents,
            "timing": timing,
        }


def _reason(action: str, best: float | None, recent: bool, pubmed: dict, answerable: bool, any_documents: bool) -> str:
    best_text = "no passages" if best is None else f"best relevance {best:.1f}"
    text = {
        CORRECT: f"The library answers the question ({best_text}).",
        AMBIGUOUS: f"The library only partly answers the question ({best_text}).",
        INCORRECT: f"Nothing in the library answers the question ({best_text}).",
    }[action]
    if recent:
        text += " The question asks for recent evidence."
    if pubmed.get("used"):
        text += " PubMed was searched instead." if action == INCORRECT else " PubMed was searched as well."
    if pubmed.get("error"):
        text += f" {pubmed['error']}"
    if not answerable:
        text += (" Only partly relevant passages were found: they are listed, but are not enough to answer from."
                 if any_documents else " No passage was relevant enough to answer from.")
    return text
