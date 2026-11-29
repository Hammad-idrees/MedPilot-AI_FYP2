"""Augmentation, candidate models and probability calibration.

Augmentation simulates how a doctor enters a case: a few of the patient's symptoms (2 to 8), sometimes one
unrelated symptom. It is applied only to training rows, after the train/test split, so no copy of a test case
can reach training. Every disease gets the same number of simulated cases, split equally between the datasets
that contain it.

Calibration is cross-fitted: the base model is refitted on 3 folds of the training rows, its out-of-fold
probabilities on the real (not simulated) rows train the calibrator, and the final base model is fitted on all
training rows. The calibrator therefore never learns from probabilities the model produced on its own training data.
"""
from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
import pandas as pd
from scipy.optimize import minimize_scalar
from sklearn.base import BaseEstimator, ClassifierMixin
from sklearn.ensemble import RandomForestClassifier, StackingClassifier, VotingClassifier
from sklearn.isotonic import IsotonicRegression
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import StratifiedKFold
from sklearn.naive_bayes import BernoulliNB
from sklearn.neighbors import KNeighborsClassifier
from sklearn.neural_network import MLPClassifier
from sklearn.svm import SVC
from xgboost import XGBClassifier

from .vocabulary import DISEASE_IDS, SYMPTOM_IDS, SYMPTOMS

RANDOM_STATE = 7
EPS = 1e-6
IMPLIES = {s["id"]: s.get("implies", []) for s in SYMPTOMS}
# symptoms implied by another one are re-added after sampling, so they are not sampled on their own
IMPLIED_ONLY = {"fever"}

DEFAULT_PARAMS = {
    "naive_bayes": {"alpha": 1.0},
    "logistic_regression": {"C": 1.0},
    "random_forest": {"max_depth": None, "min_samples_leaf": 1},
    "gradient_boosting": {"max_depth": 3, "n_estimators": 200},
    "svm": {"C": 1.0},
    "knn": {"n_neighbors": 25},
    "neural_network": {"hidden": 64, "alpha": 1e-3},
}
GRIDS = {
    "naive_bayes": [{"alpha": a} for a in (0.1, 0.3, 1.0, 3.0)],
    "logistic_regression": [{"C": c} for c in (0.03, 0.1, 0.3, 1.0, 3.0)],
    "random_forest": [{"max_depth": d, "min_samples_leaf": m} for d in (None, 8) for m in (1, 3)],
    "gradient_boosting": [{"max_depth": d, "n_estimators": 200} for d in (2, 4)],
    "svm": [{"C": 3.0}],  # the slowest model to fit; a second setting changed little and doubled its cost
    "knn": [{"n_neighbors": k} for k in (15, 40)],
    "neural_network": [{"hidden": 64, "alpha": a} for a in (1e-3, 1e-2)],
}
# single models, then the two ensembles (soft voting of NB + LR, and stacking of all single models through a meta-model)
SINGLE_FAMILIES = ["naive_bayes", "logistic_regression", "random_forest", "gradient_boosting", "svm", "knn", "neural_network"]
FAMILIES = [*SINGLE_FAMILIES, "ensemble", "stacking"]
# what goes into the stacking ensemble: the fast, diverse single models (random forest and SVM add time but little diversity)
STACK_MEMBERS = ["naive_bayes", "logistic_regression", "gradient_boosting", "knn", "neural_network"]
CALIBRATIONS = ["none", "temperature", "sigmoid", "isotonic"]


class LabelledXGB(BaseEstimator, ClassifierMixin):
    """XGBoost needs class labels 0..n-1; this keeps the disease names as `classes_` like every other model."""

    def __init__(self, max_depth: int = 3, n_estimators: int = 200, n_jobs: int = 1):
        self.max_depth = max_depth
        self.n_estimators = n_estimators
        self.n_jobs = n_jobs

    def fit(self, X, y):
        self.classes_, codes = np.unique(y, return_inverse=True)
        self.model_ = XGBClassifier(n_estimators=self.n_estimators, max_depth=self.max_depth, learning_rate=0.1, subsample=0.8,
                                    colsample_bytree=0.8, eval_metric="mlogloss", random_state=RANDOM_STATE, n_jobs=self.n_jobs,
                                    enable_categorical=False, verbosity=0)
        self.model_.fit(X, codes)
        return self

    def predict_proba(self, X):
        return self.model_.predict_proba(X)

    def predict(self, X):
        return self.classes_[self.predict_proba(X).argmax(axis=1)]


@dataclass
class Settings:
    """Sizes that the quick test mode shrinks."""

    per_disease: int = 300
    outer_folds: int = 5
    inner_folds: int = 3
    calibration_folds: int = 3
    forest_trees: int = 300
    robustness_draws: int = 5
    grids: dict = field(default_factory=lambda: GRIDS)
    n_jobs: int = 1  # threads per model; the evaluation runs its outer folds in parallel instead
    parallel_folds: int = 5  # outer folds evaluated at the same time
    tune_jobs: int = 1  # settings tried at the same time while tuning (used for the final model, which runs alone)


QUICK = Settings(per_disease=60, outer_folds=2, inner_folds=2, calibration_folds=2, forest_trees=40, robustness_draws=1,
                 grids={family: [DEFAULT_PARAMS[family]] for family in SINGLE_FAMILIES}, parallel_folds=1)


# ---------------------------------------------------------------- symptom sets

def expand(symptoms: set[str]) -> set[str]:
    out, stack = set(), list(symptoms)
    while stack:
        s = stack.pop()
        if s not in out:
            out.add(s)
            stack.extend(IMPLIES.get(s, []))
    return out


def to_matrix(symptom_sets: list[set[str]]) -> np.ndarray:
    index = {s: i for i, s in enumerate(SYMPTOM_IDS)}
    X = np.zeros((len(symptom_sets), len(SYMPTOM_IDS)), dtype=np.float64)
    for row, symptoms in enumerate(symptom_sets):
        for s in symptoms:
            X[row, index[s]] = 1.0
    return X


def row_sets(frame: pd.DataFrame) -> list[set[str]]:
    values = frame[SYMPTOM_IDS].to_numpy()
    return [{SYMPTOM_IDS[j] for j in np.flatnonzero(row)} for row in values]


def sample_subset(symptoms: set[str], k: int, rng: np.random.Generator) -> set[str]:
    """k of the patient's symptoms (implied ones re-added), as a doctor who types only a few would enter them."""
    pool = sorted(symptoms - IMPLIED_ONLY) or sorted(symptoms)
    k = min(k, len(pool))
    return expand(set(rng.choice(pool, size=k, replace=False)))


def symptom_pools(frame: pd.DataFrame) -> dict[str, list[str]]:
    """Each disease's symptoms in the data, as many times as they occur (so common ones are drawn more often)."""
    pools: dict[str, list[str]] = {}
    for disease, rows in frame.groupby("label"):
        pools[disease] = [s for st in row_sets(rows) for s in sorted(st - IMPLIED_ONLY)]
    return pools


def add_confusers(chosen: set[str], disease: str, pools: dict[str, list[str]], n: int, rng: np.random.Generator) -> set[str]:
    """Adds n symptoms typical of OTHER diseases. Real patients overlap: a pneumonia patient loses weight, a viral fever
    brings night sweats. The public datasets have almost none of this overlap, which is what made the model overconfident."""
    others = [d for d in pools if d != disease and pools[d]]
    out = set(chosen)
    for _ in range(n):
        if not others:
            break
        pool = pools[others[rng.integers(len(others))]]
        out.add(pool[rng.integers(len(pool))])
    return expand(out)


def realistic_case(base: set[str], disease: str, pools: dict[str, list[str]], rng: np.random.Generator,
                   k_range: tuple[int, int] = (2, 8), confuser_odds: tuple[float, float] = (0.6, 0.3)) -> set[str]:
    """A doctor's entry: a few of the patient's symptoms, often with one or two that point to another disease."""
    upper = min(k_range[1], len(base - IMPLIED_ONLY) or 1)
    k = int(rng.integers(min(k_range[0], upper), upper + 1))
    chosen = sample_subset(base, k, rng)
    n = int(rng.random() < confuser_odds[0]) + int(rng.random() < confuser_odds[1])
    return add_confusers(chosen, disease, pools, n, rng) if n else chosen


def augment(frame: pd.DataFrame, per_disease: int, rng: np.random.Generator, noise: float = 0.15,
            include_originals: bool = True) -> tuple[np.ndarray, np.ndarray]:
    sets: list[set[str]] = []
    labels: list[str] = []
    pools = symptom_pools(frame)
    for disease, rows in frame.groupby("label"):
        sources = sorted(rows["source"].unique())
        for source in sources:
            pool = row_sets(rows[rows["source"] == source])
            for _ in range(per_disease // len(sources)):
                chosen = realistic_case(pool[rng.integers(len(pool))], disease, pools, rng)
                if rng.random() < noise:  # and occasionally a symptom unrelated to any of the nine
                    chosen = expand(chosen | {SYMPTOM_IDS[rng.integers(len(SYMPTOM_IDS))]})
                sets.append(chosen)
                labels.append(disease)
        if include_originals:
            sets.extend(row_sets(rows))
            labels.extend([disease] * len(rows))
    return to_matrix(sets), np.array(labels)


# ---------------------------------------------------------------- candidates

def build(family: str, params: dict, settings: Settings, ensemble_params: dict | None = None):
    """A fresh, unfitted model. `ensemble_params` holds the tuned settings of each single model, used by the two ensembles."""
    if family == "naive_bayes":
        return BernoulliNB(alpha=params["alpha"])
    if family == "logistic_regression":
        return LogisticRegression(C=params["C"], max_iter=5000)
    if family == "random_forest":
        return RandomForestClassifier(n_estimators=settings.forest_trees, max_depth=params["max_depth"],
                                      min_samples_leaf=params["min_samples_leaf"], random_state=RANDOM_STATE, n_jobs=settings.n_jobs)
    if family == "gradient_boosting":
        return LabelledXGB(max_depth=params["max_depth"], n_estimators=params["n_estimators"], n_jobs=settings.n_jobs)
    if family == "svm":
        # RBF kernel; probability=True fits Platt scaling internally so the SVM gives probabilities like the others
        return SVC(C=params["C"], kernel="rbf", gamma="scale", probability=True, random_state=RANDOM_STATE)
    if family == "knn":
        # Jaccard distance compares which symptoms two cases share; every neighbour counts the same
        return KNeighborsClassifier(n_neighbors=params["n_neighbors"], metric="jaccard", weights="uniform")
    if family == "neural_network":
        return MLPClassifier(hidden_layer_sizes=(params["hidden"],), alpha=params["alpha"], max_iter=600, early_stopping=True,
                             random_state=RANDOM_STATE)
    ep = {**DEFAULT_PARAMS, **(ensemble_params or {})}
    if family == "ensemble":
        return VotingClassifier(
            [("nb", build("naive_bayes", ep["naive_bayes"], settings)), ("lr", build("logistic_regression", ep["logistic_regression"], settings))],
            voting="soft",
        )
    if family == "stacking":
        # each member's out-of-fold probabilities (3 folds) feed a logistic-regression meta-model that learns how far to trust each
        return StackingClassifier(
            [(m, build(m, ep[m], settings)) for m in STACK_MEMBERS],
            final_estimator=LogisticRegression(C=1.0, max_iter=5000),
            stack_method="predict_proba",
            cv=3,
        )
    raise ValueError(family)


def aligned_proba(estimator, X: np.ndarray) -> np.ndarray:
    """Probabilities in DISEASE_IDS order; a disease absent from the training data gets 0."""
    raw = estimator.predict_proba(X)
    out = np.zeros((X.shape[0], len(DISEASE_IDS)))
    for j, cls in enumerate(estimator.classes_):
        out[:, DISEASE_IDS.index(cls)] = raw[:, j]
    return out


# ---------------------------------------------------------------- calibration

def _normalise(p: np.ndarray) -> np.ndarray:
    p = np.clip(p, 0, None)
    total = p.sum(axis=1, keepdims=True)
    uniform = np.full_like(p, 1.0 / p.shape[1])
    return np.where(total > 0, p / np.where(total > 0, total, 1), uniform)


class Calibrator:
    """Maps raw class probabilities to calibrated ones. `none` is the identity."""

    def __init__(self, method: str = "none") -> None:
        self.method = method
        self.temperature = 1.0
        self.per_class: list = []
        self.active: np.ndarray | None = None

    def fit(self, p: np.ndarray, y: np.ndarray) -> "Calibrator":
        y_idx = np.array([DISEASE_IDS.index(v) for v in y])
        self.active = p.sum(axis=0) > 0  # classes the model can predict at all
        if self.method == "temperature":
            logp = np.log(np.clip(p, EPS, 1))

            def nll(log_t: float) -> float:
                q = _softmax(logp / np.exp(log_t), self.active)
                return -float(np.mean(np.log(np.clip(q[np.arange(len(y_idx)), y_idx], EPS, 1))))

            self.temperature = float(np.exp(minimize_scalar(nll, bounds=(-3, 3), method="bounded").x))
        elif self.method in ("sigmoid", "isotonic"):
            self.per_class = []
            for k in range(p.shape[1]):
                target = (y_idx == k).astype(int)
                if not self.active[k] or target.min() == target.max():
                    self.per_class.append(None)
                    continue
                if self.method == "sigmoid":
                    feature = _logit(p[:, k]).reshape(-1, 1)
                    self.per_class.append(LogisticRegression(C=1e4, max_iter=2000).fit(feature, target))
                else:
                    self.per_class.append(IsotonicRegression(out_of_bounds="clip", y_min=0, y_max=1).fit(p[:, k], target))
        return self

    def transform(self, p: np.ndarray) -> np.ndarray:
        if self.method == "none":
            return p
        if self.method == "temperature":
            return _softmax(np.log(np.clip(p, EPS, 1)) / self.temperature, self.active)
        out = np.zeros_like(p)
        for k, model in enumerate(self.per_class):
            if model is None:
                out[:, k] = p[:, k]
            elif self.method == "sigmoid":
                out[:, k] = model.predict_proba(_logit(p[:, k]).reshape(-1, 1))[:, 1]
            else:
                out[:, k] = model.predict(p[:, k])
        return _normalise(out)


def _logit(p: np.ndarray) -> np.ndarray:
    p = np.clip(p, EPS, 1 - EPS)
    return np.log(p / (1 - p))


def _softmax(z: np.ndarray, active: np.ndarray | None) -> np.ndarray:
    z = z.copy()
    if active is not None:
        z[:, ~active] = -np.inf
    z = z - z.max(axis=1, keepdims=True)
    e = np.exp(z)
    return e / e.sum(axis=1, keepdims=True)


# ---------------------------------------------------------------- fitted model

@dataclass
class FittedModel:
    family: str
    params: dict
    calibration: str
    estimator: object
    calibrator: Calibrator
    shift_temperature: float = 1.0

    def calibrated_proba(self, X: np.ndarray) -> np.ndarray:
        """Calibrated to the training data (what the evaluation of calibration measures)."""
        return self.calibrator.transform(aligned_proba(self.estimator, X))

    def predict_proba(self, X: np.ndarray) -> np.ndarray:
        """What the application shows: the calibrated probabilities, tempered for dataset shift (see SHIFT_TEMPERATURE)."""
        return temper(self.calibrated_proba(X), self.shift_temperature)


# Dataset-shift tempering: a clinical assumption, not a learned value. In the two public datasets each disease is an almost
# fixed symptom list, so on them a handful of classic symptoms is right about 99% of the time, and calibration on that data
# (correctly) says 99%. Real patients overlap far more (night sweats and weight loss also come with HIV, lymphoma or
# pneumonia), which the data cannot show. The displayed probabilities are therefore softened as p^(1/T), renormalised. This
# keeps the ranking and the accuracy exactly as they are and changes only how strongly they are stated. The temperature fitted
# on the hardest simulated entries (2 symptoms plus 2 of other diseases) is reported next to it in the evaluation.
# 2.0 suited the 9-disease model; with 19 diseases the probabilities already spread over more look-alikes, and 2.0 made them
# far too low (41% shown where the model was right 69% of the time), so 1.5 is used: still above the data-fitted value (~1.36).
SHIFT_TEMPERATURE = 1.5


def temper(p: np.ndarray, temperature: float) -> np.ndarray:
    if temperature == 1.0:
        return p
    z = np.log(np.clip(p, EPS, 1)) / temperature
    z[p <= 0] = -np.inf  # a disease the model cannot predict at all stays at 0
    z = z - z.max(axis=1, keepdims=True)
    e = np.exp(z)
    return e / e.sum(axis=1, keepdims=True)


FAMILY_NAMES = {
    "naive_bayes": "Bernoulli Naive Bayes",
    "logistic_regression": "multinomial logistic regression",
    "random_forest": "random forest",
    "gradient_boosting": "gradient boosting (XGBoost)",
    "svm": "support vector machine (RBF kernel)",
    "knn": "k-nearest neighbours (Jaccard distance)",
    "neural_network": "neural network (one hidden layer)",
}
CALIBRATION_NAMES = {
    "none": "no calibration",
    "temperature": "temperature scaling",
    "sigmoid": "sigmoid (Platt) calibration",
    "isotonic": "isotonic calibration",
}


def fit_choice_description(family: str, params: dict, calibration: str, ensemble_params: dict | None) -> str:
    if family == "ensemble":
        ep = ensemble_params or {}
        core = (f"soft-voting ensemble of Bernoulli Naive Bayes (alpha {ep.get('naive_bayes', {}).get('alpha')}) and "
                f"multinomial logistic regression (C {ep.get('logistic_regression', {}).get('C')})")
    elif family == "stacking":
        core = ("stacking ensemble of " + ", ".join(FAMILY_NAMES[m].split(" (")[0] for m in STACK_MEMBERS)
                + ", combined by a logistic-regression meta-model")
    else:
        settings = ", ".join(f"{k} {v}" for k, v in params.items())
        core = f"{FAMILY_NAMES[family]} ({settings})"
    return f"{core[0].upper()}{core[1:]}, {CALIBRATION_NAMES[calibration]}"


# How messy a hard real-world entry is assumed to be: 2 to 4 of the patient's symptoms, usually one and often two symptoms of
# other diseases. Calibrating on such entries (as well as typical ones) keeps the probabilities honest outside the clean
# public datasets, where each disease is an almost fixed symptom list and the model would otherwise claim near-certainty.
CALIBRATION_NOISE = {"k_range": (2, 4), "confuser_odds": (0.9, 0.6)}


def calibration_rows(frame: pd.DataFrame, rng: np.random.Generator, pools: dict[str, list[str]] | None = None) -> tuple[np.ndarray, np.ndarray]:
    """The cases calibration learns from: the sentences as written, plus realistic doctor entries made from every case
    (a few symptoms, often with one or two from another disease). Calibrating on these teaches the model how confident it
    may be on real, overlapping presentations rather than on the clean datasets."""
    pools = pools or symptom_pools(frame)
    s2d = frame[frame["source"] == "s2d"]
    itachi = frame[frame["source"] != "s2d"]  # every profile source (itachi, DDXPlus)
    sets, labels = row_sets(s2d), list(s2d["label"])
    for source_frame, variants in ((s2d, 1), (itachi, 2)):
        for s, label in zip(row_sets(source_frame), source_frame["label"]):
            for _ in range(variants):
                # a typical entry, and a hard one (few symptoms, up to two pointing elsewhere): the assumption about how
                # messy real input is, stated once here (CALIBRATION_NOISE)
                sets.append(realistic_case(s, label, pools, rng, k_range=(2, 5)))
                labels.append(label)
                sets.append(realistic_case(s, label, pools, rng, **CALIBRATION_NOISE))
                labels.append(label)
    return to_matrix(sets), np.array(labels)


def fit_model(frame: pd.DataFrame, family: str, params: dict, calibration: str, settings: Settings, seed: int,
              ensemble_params: dict | None = None) -> FittedModel:
    """A model as it is evaluated: calibrated, not tempered (the evaluation applies SHIFT_TEMPERATURE where it says so)."""
    return fit_models(frame, family, params, [calibration], settings, seed, ensemble_params)[calibration]


def fit_models(frame: pd.DataFrame, family: str, params: dict, methods: list[str], settings: Settings, seed: int,
               ensemble_params: dict | None = None) -> dict[str, FittedModel]:
    """One base model and one set of out-of-fold probabilities, shared by every calibration method asked for."""
    rng = np.random.default_rng(seed)
    X, y = augment(frame, settings.per_disease, rng)
    estimator = build(family, params, settings, ensemble_params).fit(X, y)
    oof = None
    if any(m != "none" for m in methods):
        oof_p, oof_y = [], []
        strat = frame["label"] + "|" + frame["source"]
        folds = StratifiedKFold(n_splits=settings.calibration_folds, shuffle=True, random_state=seed)
        # stratify on disease and source; groups too small to stratify fall back to plain disease labels
        labels_for_split = strat if strat.value_counts().min() >= settings.calibration_folds else frame["label"]
        for k, (tr, te) in enumerate(folds.split(frame, labels_for_split)):
            part_rng = np.random.default_rng(seed + 1000 + k)
            Xa, ya = augment(frame.iloc[tr], settings.per_disease, part_rng)
            part = build(family, params, settings, ensemble_params).fit(Xa, ya)
            Xc, yc = calibration_rows(frame.iloc[te], part_rng, symptom_pools(frame.iloc[tr]))
            oof_p.append(aligned_proba(part, Xc))
            oof_y.append(yc)
        oof = (np.vstack(oof_p), np.concatenate(oof_y))
    out = {}
    for method in methods:
        calibrator = Calibrator(method)
        if method != "none":
            calibrator.fit(*oof)
        out[method] = FittedModel(family, params, method, estimator, calibrator)
    return out
