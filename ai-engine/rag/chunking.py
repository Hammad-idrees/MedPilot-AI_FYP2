"""Splits a document into passages of about CHUNK_MAX_WORDS words, at sentence boundaries.

Consecutive passages share CHUNK_OVERLAP_SENTENCES sentences, so a fact that spans a boundary is still found
whole in one of them.
"""
from __future__ import annotations

import re

from . import config

# A sentence ends at . ! or ? followed by space and a capital letter or digit. Common abbreviations are protected
# first so "e.g. Aspirin" or "Fig. 2" do not end a sentence.
_ABBREVIATIONS = ("e.g.", "i.e.", "et al.", "vs.", "Fig.", "fig.", "approx.", "Dr.", "No.", "cf.")
_SENTENCE_END = re.compile(r"(?<=[.!?])\s+(?=[A-Z0-9(\[])")
_WHITESPACE = re.compile(r"\s+")


def split_sentences(text: str) -> list[str]:
    text = _WHITESPACE.sub(" ", text or "").strip()
    if not text:
        return []
    protected = text
    for i, abbreviation in enumerate(_ABBREVIATIONS):
        protected = protected.replace(abbreviation, abbreviation.replace(".", f"\u0000{i}\u0000"))
    sentences = _SENTENCE_END.split(protected)
    restored = []
    for sentence in sentences:
        for i, abbreviation in enumerate(_ABBREVIATIONS):
            sentence = sentence.replace(abbreviation.replace(".", f"\u0000{i}\u0000"), abbreviation)
        restored.append(sentence.strip())
    return [s for s in restored if s]


def _words(text: str) -> int:
    return len(text.split())


def chunk_text(text: str, max_words: int = config.CHUNK_MAX_WORDS, overlap: int = config.CHUNK_OVERLAP_SENTENCES,
               min_words: int = config.CHUNK_MIN_WORDS) -> list[str]:
    """Greedy packing of whole sentences. A single sentence longer than max_words is split by words."""
    sentences: list[str] = []
    for sentence in split_sentences(text):
        words = sentence.split()
        if len(words) <= max_words:
            sentences.append(sentence)
        else:
            sentences.extend(" ".join(words[i:i + max_words]) for i in range(0, len(words), max_words))

    # each chunk is (sentences, how many of its first sentences were carried over from the previous chunk)
    chunks: list[tuple[list[str], int]] = []
    current: list[str] = []
    carried = 0
    for sentence in sentences:
        if current and _words(" ".join(current + [sentence])) > max_words:
            chunks.append((current, carried))
            # carry the last sentence(s) over, unless they alone would overflow the next chunk
            carry = current[-overlap:] if overlap else []
            current = list(carry) if _words(" ".join(carry + [sentence])) <= max_words else []
            carried = len(current)
        current.append(sentence)
    if current:
        chunks.append((current, carried))

    # a short tail is merged into the chunk before it (without repeating the carried-over sentences)
    if len(chunks) > 1 and _words(" ".join(chunks[-1][0][chunks[-1][1]:])) < min_words:
        tail, tail_carried = chunks.pop()
        chunks[-1] = (chunks[-1][0] + tail[tail_carried:], chunks[-1][1])
    return [" ".join(sentences_) for sentences_, _ in chunks]
