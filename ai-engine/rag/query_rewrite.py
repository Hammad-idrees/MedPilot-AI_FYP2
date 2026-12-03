"""Turns a doctor's question into PubMed searches, from strict to loose.

A question such as "What fluids should be given in dengue with warning signs?" sent to PubMed as it is ANDs every
word, including "given", and often finds nothing. The rewrite keeps the content words and builds a ladder:

    1. content words AND (review / guideline / systematic review / RCT) AND abstract AND last PUBMED_YEARS years
    2. content words AND abstract (any type, any year)
    3. content words minus generic ones ("treatment", "dose", ...) AND abstract

The corrective retriever stops at the first step with enough results. Deterministic on purpose: it works offline
of any language model, and every search it sent is reported, so a result can be explained.

Privacy: only this rewritten query leaves the engine. Identifiers a doctor might type into a question (long
numbers such as a phone or record number, dates, e-mail addresses) are removed before anything is built.
"""
from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date

from . import config

_EMAIL = re.compile(r"\S+@\S+")
_DATE = re.compile(r"\b\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}\b")
_LONG_NUMBER = re.compile(r"\b\d{5,}\b")
_WORD = re.compile(r"[A-Za-z0-9][A-Za-z0-9'+-]*")

# PubMed's own stop words plus question words; none of them narrows a search usefully.
STOP_WORDS = set("""
a about above after again against all almost also although always am among an and another any are as at be because
been before being below between both but by can could did do does doing done due during each either enough especially
etc for found from further had has have having he her here hers him his how however i if in into is it its itself
just may me might more most mostly must my nearly neither no nor not obtained of often on only or other our overall
perhaps please quite rather really regarding same seem seen several she should show showed shown shows significantly
since so some such than that the their theirs them then there therefore these they this those through thus to too
under until upon use used using various very was we were what when where which while who whom whose why will with
within without would you your tell explain know given give best recommended recommend usually patient patients
person someone people case cases currently current right good
latest recent recently new newest update updated evidence
""".split())  # the last line says what kind of answer is wanted (recent, evidence), not what it is about

# Kept in the strict searches (they matter: "dengue treatment" is not "dengue diagnosis") but dropped in the last
# rung, because on their own they rarely decide whether an article is relevant.
GENERIC_WORDS = set("""
treatment treat treated treating therapy therapies management manage managed managing dose doses dosage dosing drug
drugs medication medications first-line line option options approach role effect effects effective effectiveness
efficacy indication indications long much many time duration started start starting stop clinical guideline
guidelines outcome outcomes
""".split())

STUDY_FILTER = "(review[pt] OR guideline[pt] OR practice guideline[pt] OR systematic[sb] OR randomized controlled trial[pt])"
_RECENCY = re.compile(r"\b(latest|recent|recently|newest|new evidence|updated?|current guidelines?|this year|20[2-9]\d)\b", re.I)


@dataclass(frozen=True)
class SearchStep:
    label: str
    term: str


def scrub(question: str) -> str:
    """Removes identifiers a question might carry before any of it is sent outside the engine."""
    text = _EMAIL.sub(" ", question)
    text = _DATE.sub(" ", text)
    text = _LONG_NUMBER.sub(" ", text)
    return " ".join(text.split())


def content_words(question: str) -> list[str]:
    words, seen = [], set()
    for word in _WORD.findall(scrub(question)):
        key = word.lower().strip("'")
        if key in STOP_WORDS or len(key) < 2 or key in seen:
            continue
        seen.add(key)
        words.append(key)
    return words


def asks_for_recent_evidence(question: str) -> bool:
    """'latest', 'recent', 'updated guideline', a recent year...: StatPearls alone cannot be trusted to be current."""
    return bool(_RECENCY.search(question))


def _and(words: list[str]) -> str:
    return " AND ".join(words)


def pubmed_ladder(question: str, today: date | None = None) -> list[SearchStep]:
    words = content_words(question)
    if not words:
        return []
    first_year = (today or date.today()).year - config.PUBMED_YEARS + 1
    core = [w for w in words if w not in GENERIC_WORDS]
    steps = [
        SearchStep("recent reviews and trials",
                   f"({_and(words)}) AND {STUDY_FILTER} AND hasabstract AND {first_year}:3000[dp]"),
        SearchStep("all articles", f"({_and(words)}) AND hasabstract"),
    ]
    if core and core != words:
        steps.append(SearchStep("key terms only", f"({_and(core)}) AND hasabstract"))
    return steps
