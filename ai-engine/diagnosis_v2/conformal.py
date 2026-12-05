"""Phase 3b: conformal answer sets: "with 90% confidence the disease is one of these".

Split conformal prediction (Vovk et al.; Angelopoulos & Bates, 2021). On a calibration set of n cases with known
answers, each case gets a score: how surprised the model was by the right answer.
  LAC  score = 1 - p(true disease)                         (smallest sets on average; Sadinle et al., 2019)
  APS  score = total probability of the diseases ranked at or above the true one   (sizes adapt to difficulty)
q is the ceil((n + 1)(1 - alpha)) / n quantile of the scores. A new case's set holds every disease whose score would be
at most q. If new cases are like the calibration cases (exchangeable), the set contains the right disease with
probability at least 1 - alpha.

Calibrated on the REAL validation cases (patient sentences and Kaggle rows), because the app's patients write free text
like them; the DDXPlus cases are much easier and would give sets that are too small for real patients.
The set always holds at least the top disease. A case is "confident" when its set has a single disease.

Mondrian version (Vovk 2003): one quantile per group of cases with 2, 3 or 4+ symptoms. A single quantile fitted on
full cases (about 5 symptoms) covered only ~65-70% of cases that start from 2 symptoms (Phase 4 simulation), because
those are harder; per-group quantiles fix that. Calibration adds copies of the real validation cases cut down to 2 and
3 of their symptoms.
"""
from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

from .schemas import AnswerSet


def scores(p: np.ndarray, y: np.ndarray, method: str) -> np.ndarray:
    if method == "lac":
        return 1.0 - p[np.arange(len(y)), y]
    if method == "aps":
        p_true = p[np.arange(len(y)), y]
        return np.array([row[row >= t].sum() for row, t in zip(p, p_true)])
    raise ValueError(method)


def quantile(s: np.ndarray, alpha: float) -> float:
    n = len(s)
    k = math.ceil((n + 1) * (1 - alpha))
    if k > n:
        return 1.0  # too few calibration cases for this alpha: the set is every disease
    return float(np.sort(s)[k - 1])


def sets(p: np.ndarray, q: float, method: str) -> list[np.ndarray]:
    out = []
    for row in p:
        order = np.argsort(-row)
        if method == "lac":
            members = np.flatnonzero(1.0 - row <= q)
        else:
            cumulative = np.cumsum(row[order])
            # every disease whose APS score (mass at or above it) is within q: exactly the calibration rule
            members = order[: int(np.searchsorted(cumulative, q + 1e-12, side="right"))]
        if len(members) == 0:
            members = order[:1]
        out.append(np.array(sorted(members, key=lambda i: -row[i])))
    return out


def evaluate(p: np.ndarray, y: np.ndarray, q: float, method: str) -> dict:
    s = sets(p, q, method)
    sizes = np.array([len(x) for x in s])
    covered = np.array([yi in x for x, yi in zip(s, y)])
    single = sizes == 1
    return {"n": int(len(y)), "coverage": round(float(covered.mean()), 4), "mean_size": round(float(sizes.mean()), 3),
            "median_size": float(np.median(sizes)), "single_disease_share": round(float(single.mean()), 4),
            "single_disease_accuracy": round(float(covered[single].mean()), 4) if single.any() else None,
            "size_distribution": {str(k): int(v) for k, v in zip(*np.unique(sizes, return_counts=True))}}


def bucket(n_findings: int | None) -> str:
    """Mondrian groups by how many distinct symptoms the patient gave: fewer symptoms, harder case, wider set."""
    if n_findings is None or n_findings >= 4:
        return "4+"
    return str(max(2, n_findings))


BUCKETS = ["2", "3", "4+"]


@dataclass
class ConformalSets:
    """Pipeline uncertainty stage. With `q_by_bucket` (Mondrian conformal) the quantile depends on how many symptoms the
    patient gave, so the coverage holds for sparse cases too, not only on average; `q` is the single-quantile fallback."""

    q: float
    alpha: float
    method: str
    labels: list[str]
    q_by_bucket: dict[str, float] | None = None
    uses_findings: bool = True

    def quantile_for(self, n_findings: int | None) -> float:
        return self.q_by_bucket.get(bucket(n_findings), self.q) if self.q_by_bucket else self.q

    def _set(self, probabilities: dict[str, float], findings=None) -> list[str]:
        p = np.array([[probabilities.get(d, 0.0) for d in self.labels]])
        q = self.quantile_for(distinct(findings.present) if findings is not None else None)
        return [self.labels[i] for i in sets(p, q, self.method)[0]]

    def answer_set(self, probabilities: dict[str, float], findings=None) -> AnswerSet:
        method = f"conformal-{self.method}" + ("-mondrian" if self.q_by_bucket else "")
        return AnswerSet(diseases=self._set(probabilities, findings), coverage=1 - self.alpha, method=method)

    def abstain(self, probabilities: dict[str, float], findings=None) -> bool:
        return len(self._set(probabilities, findings)) > 1


def distinct(symptoms) -> int:
    """Symptoms counted as v1 does: "fever" does not count again when high or low fever is there."""
    symptoms = set(symptoms)
    return len(symptoms - {"fever"}) if symptoms & {"fever_high", "fever_low"} else len(symptoms)
