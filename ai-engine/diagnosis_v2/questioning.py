"""Phase 4: the next best question, chosen by expected information gain.

When the answer set holds more than one disease, the system asks about the symptom whose answer is expected to reduce
the uncertainty (entropy of the disease probabilities) the most:

    gain(s) = H(p) - [ P(yes) H(p | yes) + P(no) H(p | no) ],    P(yes) = sum_d p(d) P(s | d)

P(s | d), how often symptom s occurs in disease d, comes from the training cases (add-one smoothed, limited to
[0.01, 0.99]). Each question has a cost (1 for a symptom question); the score is gain / cost, so dearer questions must
earn their place. Asking stops (Chain-of-Diagnosis style) when the answer set has one disease, when no question gains at
least MIN_GAIN bits, or after MAX_QUESTIONS.

The core model learns only from symptoms that are present, so a "no" answer would change nothing. AbsentFindings fixes
that: every finding known to be absent ("no cough", or answered no) multiplies each disease by (1 - P(s | d))^strength,
Bayes' rule for a negative finding. Its strength is chosen on simulated questioning of validation cases.
"""
from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import pandas as pd

from .data.diseases import DISEASE_IDS
from .data.vocabulary import SYMPTOM_IDS, SYMPTOM_LABELS
from .schemas import CaseInput, EvidenceOutput, Findings, Question

MIN_GAIN = 0.05  # bits
MAX_QUESTIONS = 5
LIMITS = (0.01, 0.99)
# general symptoms implied by more specific ones are not asked on their own ("fever" is covered by "high fever" questions)
NOT_ASKED = {"fever_high", "fever_low"}


def learn_frequencies(train: pd.DataFrame) -> np.ndarray:
    """P(symptom | disease) as a (diseases x symptoms) matrix, from the training cases."""
    counts = train.groupby("label")[SYMPTOM_IDS].sum().reindex(DISEASE_IDS)
    n = train["label"].value_counts().reindex(DISEASE_IDS)
    return ((counts + 1).div(n + 2, axis=0)).clip(*LIMITS).to_numpy(dtype=float)


def entropy(p: np.ndarray) -> np.ndarray:
    q = np.clip(p, 1e-12, 1)
    return -(q * np.log2(q)).sum(axis=-1)


def expected_gains(p: np.ndarray, freq: np.ndarray) -> np.ndarray:
    """Expected information gain (bits) of asking each symptom, for one probability vector p over the diseases."""
    yes = p[:, None] * freq                       # (diseases, symptoms)
    no = p[:, None] * (1 - freq)
    p_yes, p_no = yes.sum(axis=0), no.sum(axis=0)
    h_yes = entropy((yes / p_yes).T)
    h_no = entropy((no / p_no).T)
    return entropy(p) - (p_yes * h_yes + p_no * h_no)


@dataclass
class SymptomTable:
    freq: np.ndarray                     # (diseases, symptoms), P(s | d)
    diseases: list[str]
    symptoms: list[str]

    def save(self, path: Path) -> None:
        path.write_text(json.dumps({"diseases": self.diseases, "symptoms": self.symptoms,
                                    "freq": np.round(self.freq, 5).tolist()}), encoding="utf-8")

    @classmethod
    def load(cls, path: Path) -> "SymptomTable":
        data = json.loads(Path(path).read_text(encoding="utf-8"))
        return cls(freq=np.array(data["freq"]), diseases=data["diseases"], symptoms=data["symptoms"])


class AbsentFindings:
    """Evidence stage: Bayes' rule for findings known to be absent (negated in the text or answered no)."""

    name = "absent_findings"
    uses_findings = True

    def __init__(self, table: SymptomTable, strength: float = 1.0) -> None:
        self.table, self.strength = table, strength
        self._col = {s: i for i, s in enumerate(table.symptoms)}

    def factor_vector(self, absent: set[str]) -> np.ndarray:
        cols = [self._col[s] for s in absent if s in self._col]
        if not cols:
            return np.ones(len(self.table.diseases))
        return np.prod(1 - self.table.freq[:, cols], axis=1) ** self.strength

    def evaluate(self, case: CaseInput, findings: Findings | None = None) -> EvidenceOutput:
        absent = set(findings.absent) if findings else {s for s, v in case.answers.items() if not v}
        f = self.factor_vector(absent)
        used = [{"item": s, "value": "absent"} for s in sorted(absent) if s in self._col]
        return EvidenceOutput(source=self.name, factors={d: float(x) for d, x in zip(self.table.diseases, f) if x != 1.0},
                              used=used)


class InfoGainQuestioner:
    """Pipeline questioner: the unasked symptom with the highest expected gain per unit cost."""

    def __init__(self, table: SymptomTable, costs: dict[str, float] | None = None, min_gain: float = MIN_GAIN) -> None:
        self.table, self.costs, self.min_gain = table, costs or {}, min_gain

    def ranked(self, p: np.ndarray, known: set[str]) -> list[tuple[str, float]]:
        gains = expected_gains(p, self.table.freq)
        out = [(s, float(g) / self.costs.get(s, 1.0)) for s, g in zip(self.table.symptoms, gains)
               if s not in known and s not in NOT_ASKED]
        return sorted(out, key=lambda x: -x[1])

    def next_question(self, case: CaseInput, findings: Findings, probabilities: dict[str, float]) -> Question | None:
        p = np.array([probabilities.get(d, 0.0) for d in self.table.diseases])
        known = set(findings.present) | set(findings.absent) | set(case.answers)
        ranked = self.ranked(p / p.sum(), known)
        if not ranked or ranked[0][1] < self.min_gain or len(case.answers) >= MAX_QUESTIONS:
            return None
        target, gain = ranked[0]
        return Question(target=target, kind="symptom", text=f"Do you have {SYMPTOM_LABELS.get(target, target).lower()}?",
                        expected_gain=round(gain, 4), cost=self.costs.get(target, 1.0))
