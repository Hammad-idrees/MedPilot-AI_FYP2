"""The knowledge model: Bayes' rule over a disease-symptom frequency table (naive Bayes).

    P(d | findings) ∝ P(d) · Π_present P(s | d) · Π_absent (1 − P(s | d))

It differs from XGBoost in the way that matters for an ensemble:
  * it is generative and transparent: every factor is "how often this symptom occurs in this disease";
  * it separates "absent" (the patient said no) from "not asked": unmentioned symptoms are left out, while a "no"
    lowers the diseases where the symptom is typical. XGBoost cannot tell the two apart.
P(s | d) is the Phase 4 table (training cases, add-one smoothed, limited to [0.01, 0.99]); the prior is uniform, like
the balanced training set. Naive Bayes is over-confident (it treats symptoms as independent), so its output is tempered
with a temperature fitted on validation cases.
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from ..questioning import SymptomTable
from .metrics import temper


@dataclass
class KnowledgeModel:
    table: SymptomTable
    temperature: float = 1.0

    def log_posterior(self, present: np.ndarray, absent: np.ndarray | None = None) -> np.ndarray:
        """present/absent: (cases, symptoms) 0/1 matrices in the table's symptom order."""
        log_f, log_not = np.log(self.table.freq), np.log(1 - self.table.freq)   # (diseases, symptoms)
        z = present @ log_f.T
        if absent is not None:
            z = z + absent @ log_not.T
        return z

    def predict_proba(self, present: np.ndarray, absent: np.ndarray | None = None, raw: bool = False) -> np.ndarray:
        z = self.log_posterior(present, absent)
        z = z - z.max(axis=1, keepdims=True)
        p = np.exp(z)
        p /= p.sum(axis=1, keepdims=True)
        return p if raw else temper(p, self.temperature)
