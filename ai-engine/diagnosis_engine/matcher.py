
"""Turns free text ("high fever, no cough, bukhar") into the model's symptom ids.

Steps: normalise (lower case, apostrophes removed), correct misspellings towards known words ("apetite"),
split into clauses, find every symptom pattern, drop overlaps listed in SUPPRESSES, and mark a match as
negated when a negation word governs it ("no cough", "without chills", "khansi nahi").
"""
from __future__ import annotations

import difflib
import re
from dataclasses import dataclass, field

from .vocabulary import EXTRA_WORDS, SUPPRESSES, SYMPTOMS

# Negation words that act on the symptoms after them ("no cough") and, for Urdu word order and terse notes,
# on the symptom just before them ("khansi nahi", "fever absent").
PRE_NEGATION = {"no", "not", "without", "denies", "denied", "deny", "never", "nahi", "nai", "nahin", "negative",
                "absent", "dont", "doesnt", "didnt", "havent", "hasnt", "nor"}
POST_NEGATION = {"nahi", "nai", "nahin", "absent", "negative"}
# Words that end a negation's reach: "no cough and high fever" negates only the cough.
NEGATION_STOP = {"and", "with", "then", "also", "plus", "but"}
NEGATION_WINDOW = 5
POST_WINDOW = 2

CLAUSE_SPLIT = re.compile(r"[.;:!?\n,()]|\b(?:but|however|although|though|except|yet|whereas)\b")
WORD = re.compile(r"[a-z]+")


def normalise(text: str) -> str:
    text = str(text or "").lower()
    text = text.replace("’", "'").replace("‘", "'").replace("`", "'")
    text = text.replace("'", "")
    text = re.sub(r"[-/_]", " ", text)
    text = re.sub(r"[^a-z0-9.,;:!?()\n ]", " ", text)
    return re.sub(r"[ \t]+", " ", text).strip()


@dataclass
class Match:
    symptom: str
    text: str
    negated: bool
    start: int = 0
    end: int = 0


@dataclass
class MatchResult:
    present: set[str] = field(default_factory=set)
    negated: set[str] = field(default_factory=set)
    matches: list[Match] = field(default_factory=list)
    unrecognised: list[str] = field(default_factory=list)


def _known_words(symptoms: list[dict] = SYMPTOMS, extra_words: list[str] = EXTRA_WORDS) -> set[str]:
    words = {w for w in extra_words}
    for symptom in symptoms:
        for pattern in symptom["patterns"]:
            # whole literal words only: a run touching a regex symbol ("frequen(?:t|cy)", "vomit\w*", "ha?emoptysis")
            # is a fragment, and correcting a real word towards a fragment would break the match
            words.update(re.findall(r"(?<![a-z?)\\])[a-z]{4,}(?![a-z(?*+\\{])", pattern))
    return words


class SymptomMatcher:
    """The vocabulary defaults to this package's (v1); Diagnosis 2.0 passes its larger one."""

    def __init__(self, symptoms: list[dict] | None = None, suppresses: dict[str, list[str]] | None = None,
                 extra_words: list[str] | None = None) -> None:
        symptoms = SYMPTOMS if symptoms is None else symptoms
        self.suppresses = SUPPRESSES if suppresses is None else suppresses
        self.patterns = {
            s["id"]: re.compile(r"\b(?:" + "|".join(s["patterns"]) + r")\b") for s in symptoms
        }
        self.implies = {s["id"]: s.get("implies", []) for s in symptoms}
        self.known = _known_words(symptoms, EXTRA_WORDS if extra_words is None else extra_words)
        self._known_list = sorted(self.known)
        self._corrections: dict[str, str] = {}

    # ---- spelling
    def _correct_word(self, word: str) -> str:
        if len(word) < 5 or word in self.known:
            return word
        if word not in self._corrections:
            # a word a pattern already recognises on its own ("haemoptysis") is never "corrected"
            if any(p.fullmatch(word) for p in self.patterns.values()):
                self._corrections[word] = word
            else:
                close = difflib.get_close_matches(word, self._known_list, n=1, cutoff=0.88)
                # "smell" -> "smelly" is a different word form, not a typo: never correct by adding or dropping an ending
                ok = close and not (close[0].startswith(word) or word.startswith(close[0]))
                self._corrections[word] = close[0] if ok else word
        return self._corrections[word]

    def correct(self, text: str) -> str:
        return WORD.sub(lambda m: self._correct_word(m.group(0)), text)

    # ---- matching
    def _expand(self, symptoms: set[str]) -> set[str]:
        out, stack = set(), list(symptoms)
        while stack:
            s = stack.pop()
            if s not in out:
                out.add(s)
                stack.extend(self.implies.get(s, []))
        return out

    def _clause_matches(self, clause: str) -> list[Match]:
        found: list[Match] = []
        for symptom, pattern in self.patterns.items():
            for m in pattern.finditer(clause):
                found.append(Match(symptom, m.group(0), False, m.start(), m.end()))
        # overlap rules
        drop = set()
        for i, a in enumerate(found):
            for j, b in enumerate(found):
                if i != j and b.symptom in self.suppresses.get(a.symptom, []) and a.start < b.end and b.start < a.end:
                    drop.add(j)
        found = [m for k, m in enumerate(found) if k not in drop]

        tokens = [(m.group(0), m.start(), m.end()) for m in WORD.finditer(clause)]

        def covered(start: int, end: int, own: Match) -> bool:
            return any(o is not own and o.start <= start and end <= o.end for o in found)

        for m in found:
            before = [t for t in tokens if t[2] <= m.start]
            after = [t for t in tokens if t[1] >= m.end]
            negated = False
            for word, s, e in reversed(before[-(NEGATION_WINDOW + 1):]):
                if word in NEGATION_STOP:
                    break
                if word in PRE_NEGATION and not covered(s, e, m):
                    negated = True
                    break
            if not negated:
                for word, s, e in after[:POST_WINDOW]:
                    if word in POST_NEGATION and not covered(s, e, m):
                        negated = True
                        break
            m.negated = negated
        return found

    def match_text(self, text: str) -> MatchResult:
        clean = self.correct(normalise(text))
        result = MatchResult()
        for clause in CLAUSE_SPLIT.split(clean):
            if clause.strip():
                result.matches.extend(self._clause_matches(clause))
        positive = {m.symptom for m in result.matches if not m.negated}
        negative = {m.symptom for m in result.matches if m.negated}
        result.present = self._expand(positive)
        # a symptom mentioned both ways ("fever. no fever today") counts as present; the doctor sees both
        result.negated = negative - result.present
        return result

    def match_items(self, items: list[str]) -> MatchResult:
        """Each item is matched on its own (the form's comma-separated list); items that yield nothing are reported."""
        result = MatchResult()
        for item in items:
            if not str(item or "").strip():
                continue
            one = self.match_text(item)
            if not one.matches:
                result.unrecognised.append(str(item).strip())
            result.matches.extend(one.matches)
            result.present |= one.present
            result.negated |= one.negated
        result.negated -= result.present
        return result
