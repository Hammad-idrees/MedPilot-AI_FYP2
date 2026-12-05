"""The core model of Diagnosis 2.0: XGBoost over the 88 symptoms, 30 diseases, temperature-calibrated.

Inputs are the symptom columns only. History items and age/sex are left out on purpose: they are known for DDXPlus cases
but missing for the Kaggle and synthetic ones, so the model could learn "history missing -> a Kaggle disease" (a source
shortcut, not medicine). Context enters later as a separate Bayesian prior (Phase 3).
"""
from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
from xgboost import XGBClassifier

from ..data.diseases import DISEASE_IDS
from ..data.vocabulary import SYMPTOM_IDS
from .metrics import temper

RANDOM_STATE = 7


def make_xgb(max_depth: int, min_child_weight: float, n_estimators: int, n_jobs: int = -1,
             early_stopping_rounds: int | None = None) -> XGBClassifier:
    return XGBClassifier(objective="multi:softprob", n_estimators=n_estimators, max_depth=max_depth,
                         min_child_weight=min_child_weight, learning_rate=0.1, subsample=0.8, colsample_bytree=0.8,
                         tree_method="hist", eval_metric="mlogloss", early_stopping_rounds=early_stopping_rounds,
                         random_state=RANDOM_STATE, n_jobs=n_jobs, verbosity=0)


def to_matrix(symptom_sets: list[set[str]]) -> np.ndarray:
    index = {s: i for i, s in enumerate(SYMPTOM_IDS)}
    X = np.zeros((len(symptom_sets), len(SYMPTOM_IDS)), dtype=np.float32)
    for row, symptoms in enumerate(symptom_sets):
        for s in symptoms:
            if s in index:
                X[row, index[s]] = 1.0
    return X


@dataclass
class CoreModel:
    booster: XGBClassifier
    temperature: float
    threshold: float
    params: dict
    version: str
    labels: list[str] = field(default_factory=lambda: list(DISEASE_IDS))
    features: list[str] = field(default_factory=lambda: list(SYMPTOM_IDS))

    def predict_proba(self, X: np.ndarray) -> np.ndarray:
        """Calibrated probabilities; columns follow `labels`."""
        return temper(self.booster.predict_proba(X), self.temperature)

    def predict_sets(self, symptom_sets: list[set[str]]) -> list[dict[str, float]]:
        p = self.predict_proba(to_matrix(symptom_sets))
        return [{d: float(row[i]) for i, d in enumerate(self.labels)} for row in p]
