"""Grading: how well does each passage answer the question?

The MedCPT cross-encoder (NCBI) reads the question and the passage together, so it can tell "mentions the same
words" from "answers the question" - the bi-encoder used for retrieval cannot (its scores sit between 60 and 70
for a dengue question and for a question about car engines alike). Its score is a logit: comparable across
questions and across sources, so one set of thresholds grades library and PubMed passages alike.

`Grader` is the interface the corrective retriever depends on; tests swap in a small fake.
"""
from __future__ import annotations

import logging
import threading
from typing import Protocol, Sequence

from . import config
from .passages import Passage

logger = logging.getLogger("medpilot.rag")

RELEVANT, PARTIAL, IRRELEVANT = "relevant", "partial", "irrelevant"


def grade_of(score: float) -> str:
    if score >= config.RELEVANT_SCORE:
        return RELEVANT
    if score >= config.KEEP_SCORE:
        return PARTIAL
    return IRRELEVANT


class Grader(Protocol):
    def score(self, query: str, passages: Sequence[Passage]) -> list[float]: ...


class MedCPTCrossEncoder:
    """Loaded on first use. Runs on a GPU when there is one, otherwise on the CPU (~0.5 s a passage here)."""

    def __init__(self, model_name: str = config.CROSS_ENCODER, batch_size: int = config.GRADE_BATCH_SIZE) -> None:
        self.model_name = model_name
        self.batch_size = batch_size
        self._loaded: tuple | None = None
        self._lock = threading.Lock()

    def _load(self) -> tuple:
        with self._lock:
            if self._loaded is None:
                import torch
                from transformers import AutoModelForSequenceClassification, AutoTokenizer

                logger.info("loading %s (first use downloads it once)", self.model_name)
                device = "cuda" if torch.cuda.is_available() else "cpu"
                tokenizer = AutoTokenizer.from_pretrained(self.model_name)
                model = AutoModelForSequenceClassification.from_pretrained(self.model_name).to(device).eval()
                self._loaded = (tokenizer, model, torch, device)
            return self._loaded

    def score(self, query: str, passages: Sequence[Passage]) -> list[float]:
        if not passages:
            return []
        tokenizer, model, torch, device = self._load()
        # the article side is "title. text", the way MedCPT pairs a query with a PubMed title and abstract
        pairs = [[query, f"{p.title}. {p.text}" if p.title else p.text] for p in passages]
        scores: list[float] = []
        with torch.inference_mode():
            for start in range(0, len(pairs), self.batch_size):
                encoded = tokenizer(pairs[start:start + self.batch_size], truncation=True, padding=True,
                                    max_length=config.CROSS_MAX_TOKENS, return_tensors="pt").to(device)
                scores.extend(model(**encoded).logits.squeeze(-1).float().cpu().tolist())
        return scores
