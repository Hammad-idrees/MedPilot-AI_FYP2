"""The answer: numbered sources and a short cited summary, built from the corrective retriever's result.

Two kinds of summary share one shape, so the page shows them the same way:

- extractive (this module, no language model): the sentences of the relevant passages that best answer the
  question, word for word, each citing its source. Always available; it is also what the backend falls back to.
- generated (backend, Claude): Claude writes the summary from these numbered sources only, then every sentence is
  checked by rag/verify.py and the unsupported ones are removed before the doctor sees it.

Quoting word for word also respects StatPearls' licence (CC BY-NC-ND: no altered text). A summary is only built
when the retriever found at least one relevant passage; otherwise the answer declines and says why.
"""
from __future__ import annotations

import re
from dataclasses import dataclass

from . import config
from .chunking import split_sentences
from .grader import RELEVANT, Grader
from .passages import Passage

DISCLAIMER = ("Literature summary for a clinician, not a recommendation for a particular patient. Check the sources "
              "and local guidelines before acting.")
_WORD = re.compile(r"[a-z0-9]+")


@dataclass
class Candidate:
    text: str
    source: int        # 1-based source number
    position: int      # order inside the source, to keep the original reading order
    score: float = 0.0


def number_sources(retrieval: dict) -> list[dict]:
    """The retriever's documents as numbered sources ([1], [2], ...), with what a citation needs."""
    sources = []
    for n, doc in enumerate(retrieval.get("documents", []), start=1):
        sources.append({
            "n": n, "title": doc["title"], "url": doc["url"], "year": doc["year"], "origin": doc["origin"],
            "source": doc["source"], "sourceId": doc["sourceId"], "authors": doc.get("authors"),
            "journal": doc.get("journal"), "licence": doc.get("licence"), "grade": doc["grade"],
            "bestScore": doc["bestScore"],
            "passages": [{"id": p["id"], "section": p["section"], "text": p["text"], "grade": p["grade"]}
                         for p in doc["passages"]],
        })
    return sources


def _words(text: str) -> set[str]:
    return set(_WORD.findall(text.lower()))


def _near_duplicate(text: str, chosen: list[Candidate]) -> bool:
    """Consecutive passages overlap by a sentence, and chapters repeat themselves: skip a sentence that mostly
    repeats one already chosen."""
    words = _words(text)
    for other in chosen:
        common = len(words & _words(other.text))
        if common / max(1, min(len(words), len(_words(other.text)))) > config.EXTRACT_DUPLICATE_OVERLAP:
            return True
    return False


def extractive_summary(query: str, sources: list[dict], grader: Grader) -> list[dict]:
    """The best-answering sentences of the relevant passages, word for word, in reading order, each cited."""
    candidates: list[Candidate] = []
    for source in sources:
        if source["grade"] != RELEVANT:
            continue
        position = 0
        for passage in source["passages"]:
            if passage["grade"] != RELEVANT:
                continue
            for sentence in split_sentences(passage["text"]):
                words = len(sentence.split())
                # a question is never an answer (StatPearls lists learning questions inside some sections)
                if config.EXTRACT_MIN_WORDS <= words <= config.EXTRACT_MAX_WORDS and "?" not in sentence:
                    candidates.append(Candidate(sentence, source["n"], position))
                position += 1
    if not candidates:
        return []
    candidates = candidates[:config.EXTRACT_MAX_CANDIDATES]
    scores = grader.score(query, [Passage(f"s{i}", "sentence", "", "", c.text) for i, c in enumerate(candidates)])
    for candidate, score in zip(candidates, scores):
        candidate.score = score

    chosen: list[Candidate] = []
    for candidate in sorted(candidates, key=lambda c: c.score, reverse=True):
        if candidate.score < config.EXTRACT_MIN_SCORE or len(chosen) == config.EXTRACT_SENTENCES:
            break
        if not _near_duplicate(candidate.text, chosen):
            chosen.append(candidate)
    chosen.sort(key=lambda c: (c.source, c.position))
    return [{"text": c.text, "citations": [c.source], "score": round(c.score, 2),
             "verification": {"status": "quoted", "detail": "Quoted word for word from the cited source."}}
            for c in chosen]


def build_answer(query: str, retrieval: dict, grader: Grader) -> dict:
    sources = number_sources(retrieval)
    base = {
        "query": retrieval["query"],
        "mode": "extractive",
        "sources": sources,
        "retrieval": {k: retrieval[k] for k in ("action", "reason", "recentEvidenceRequested", "pubmed", "timing",
                                                "library", "thresholds")},
        "disclaimer": DISCLAIMER,
    }
    if not retrieval["answerable"]:
        return {**base, "status": "declined", "summary": [],
                "message": "The literature found does not answer this question well enough to summarise. "
                           + retrieval["reason"]}
    summary = extractive_summary(query, sources, grader)
    if not summary:
        return {**base, "status": "declined", "summary": [],
                "message": "No sentence in the relevant sources answers the question directly; the sources are listed."}
    return {**base, "status": "answered", "summary": summary, "message": None}
