"""The Phase 5 ensemble: a weighted average of calibrated models, plus how much they agree.

Members (each calibrated on its own with a temperature fitted on validation cases):
  xgboost    the Phase 2 core model: non-linear patterns between symptoms
  knowledge  naive Bayes over the symptom-frequency table: transparent, and uses "no" answers
  logistic   multinomial logistic regression: a smooth linear model, a third, different view
The weights are chosen on validation cases (grid over the simplex in steps of 0.1, same score as Phase 2: class-balanced
log loss on real and on DDXPlus validation cases, averaged). Averaging calibrated probabilities keeps them calibrated
to a good approximation; the conformal sets are re-fitted on the ensemble's output anyway.
"""
from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np

from .metrics import temper

MEMBERS = ["xgboost", "knowledge", "logistic"]


@dataclass
class TemperedLogistic:
    model: object          # sklearn LogisticRegression trained on class indices 0..k-1
    temperature: float
    n_classes: int

    def predict_proba(self, X: np.ndarray) -> np.ndarray:
        p = np.zeros((len(X), self.n_classes))
        p[:, self.model.classes_] = self.model.predict_proba(X)
        return temper(np.clip(p, 1e-9, 1), self.temperature)


@dataclass
class EnsembleModel:
    members: dict                   # name -> model
    weights: dict[str, float]
    labels: list[str]
    version: str = ""
    report: dict = field(default_factory=dict)

    def member_probas(self, present: np.ndarray, absent: np.ndarray | None = None) -> dict[str, np.ndarray]:
        out = {}
        for name, model in self.members.items():
            if name == "knowledge":
                out[name] = model.predict_proba(present, absent)
            else:
                out[name] = model.predict_proba(present)  # XGBoost / logistic: present symptoms only
        return out

    def combine(self, probas: dict[str, np.ndarray]) -> np.ndarray:
        total = sum(self.weights.get(n, 0.0) for n in probas)
        p = sum(self.weights.get(n, 0.0) * q for n, q in probas.items()) / total
        return p / p.sum(axis=1, keepdims=True)

    def predict_proba(self, present: np.ndarray, absent: np.ndarray | None = None) -> np.ndarray:
        return self.combine(self.member_probas(present, absent))


def simplex(step: float = 0.1, k: int = 3) -> list[tuple[float, ...]]:
    n = int(round(1 / step))
    return [(a * step, b * step, (n - a - b) * step) for a in range(n + 1) for b in range(n + 1 - a)] if k == 3 else []


def agreement_table(probas: dict[str, np.ndarray], final: np.ndarray, y: np.ndarray) -> dict:
    """Accuracy of the ensemble when all members agree on the top disease vs when they do not."""
    tops = np.vstack([q.argmax(axis=1) for q in probas.values()])
    all_agree = (tops == tops[0]).all(axis=0)
    right = final.argmax(axis=1) == y
    return {"all_agree_share": round(float(all_agree.mean()), 4),
            "accuracy_when_all_agree": round(float(right[all_agree].mean()), 4) if all_agree.any() else None,
            "accuracy_when_they_disagree": round(float(right[~all_agree].mean()), 4) if (~all_agree).any() else None}
