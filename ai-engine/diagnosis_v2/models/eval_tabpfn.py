"""Phase 5 (optional): evaluates TabPFN-3 predictions made on Modal (cloud/tabpfn_modal.py) against our models.

TabPFN is evaluated offline only: it needs a GPU and the training cases at prediction time, and its weights' licence
does not allow production use. The question answered: would a pretrained tabular foundation model beat, or add to,
our own trained models?

Same protocol as the other members: temperature fitted on validation (real and DDXPlus cases 50/50), weights of a
four-member ensemble chosen on validation, everything measured once on test.
"""
from __future__ import annotations

import json
from itertools import product
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

from ..data.diseases import DISEASE_IDS
from . import metrics
from .train_core import MODEL_DIR, REAL, load, xy


def context_sample(train: pd.DataFrame, rows: int, seed: int = 3) -> pd.DataFrame:
    """Every real training case plus an equal number of the others per disease, up to `rows` in all."""
    rng = np.random.default_rng(seed)
    real = train[train["source"].isin(REAL)]
    rest = train[~train["source"].isin(REAL)]
    per_disease = max(1, (rows - len(real)) // rest["label"].nunique())
    picked = [g.iloc[rng.permutation(len(g))[:per_disease]] for _, g in rest.groupby("label")]
    return pd.concat([real, *picked]).reset_index(drop=True)


def save_predictions(out: dict, model_dir: Path = MODEL_DIR) -> None:
    k = len(DISEASE_IDS)

    def full(p):  # columns for every disease, in DISEASE_IDS order
        q = np.zeros((len(p), k))
        q[:, out["classes"]] = p
        return q

    np.savez_compressed(model_dir / "tabpfn_raw_predictions.npz", validate_p=full(out["validate_p"]),
                        test_p=full(out["test_p"]), fit_seconds=out["fit_seconds"], predict_seconds=out["predict_seconds"])


def evaluate(model_dir: Path = MODEL_DIR) -> dict:
    frames = load()
    (X_va, y_va), (X_te, y_te) = xy(frames["validate"]), xy(frames["test"])
    real_va, real_te = (frames[s]["source"].isin(REAL).to_numpy() for s in ("validate", "test"))
    raw = np.load(model_dir / "tabpfn_raw_predictions.npz")
    w = np.where(real_va, 0.5 / real_va.sum(), 0.5 / (~real_va).sum())
    t = metrics.fit_temperature(np.clip(raw["validate_p"], 1e-9, 1), y_va, w)
    tab_va, tab_te = (metrics.temper(np.clip(raw[s], 1e-9, 1), t) for s in ("validate_p", "test_p"))

    ens = joblib.load(model_dir / "ensemble.joblib")
    members_va = {**ens.member_probas(X_va), "tabpfn": tab_va}
    members_te = {**ens.member_probas(X_te), "tabpfn": tab_te}
    names = list(members_va)

    def score(p):
        return (metrics.nll(p[real_va], y_va[real_va], True) + metrics.nll(p[~real_va], y_va[~real_va], True)) / 2

    def combine(probas, weights):
        p = sum(weights[n] * probas[n] for n in names) / sum(weights.values())
        return p / p.sum(axis=1, keepdims=True)

    best = None
    for w4 in product(range(11), repeat=len(names)):
        if sum(w4) != 10:
            continue
        weights = {n: v / 10 for n, v in zip(names, w4)}
        s = score(combine(members_va, weights))
        if best is None or s < best[0]:
            best = (s, weights)
    weights = best[1]
    with_tab = combine(members_te, weights)
    without = combine(members_te, {**ens.weights, "tabpfn": 0.0})
    groups = {"all": np.ones(len(y_te), bool), "ddxplus": ~real_te, "real": real_te}
    test = {name: {g: {k: metrics.report(p[m], y_te[m], DISEASE_IDS)[k] for k in ("top1_accuracy", "top3_accuracy", "log_loss", "ece")}
                   for g, m in groups.items()}
            for name, p in [("tabpfn", tab_te), ("xgboost", members_te["xgboost"]), ("ensemble_without", without),
                            ("ensemble_with", with_tab)]}
    right = {n: p.argmax(axis=1) == y_te for n, p in [("tabpfn", tab_te), ("xgboost", members_te["xgboost"]),
                                                       ("with", with_tab), ("without", without)]}
    report = {"model": "TabPFN-3 (Prior Labs), offline comparison; weights licence: research/evaluation only",
              "temperature": round(t, 4), "fit_seconds": float(raw["fit_seconds"]), "predict_seconds": float(raw["predict_seconds"]),
              "weights_with_tabpfn": weights, "test": test,
              "mcnemar_tabpfn_vs_xgboost": {g: metrics.mcnemar(right["tabpfn"][m], right["xgboost"][m]) for g, m in groups.items()},
              "mcnemar_ensemble_with_vs_without": {g: metrics.mcnemar(right["with"][m], right["without"][m]) for g, m in groups.items()}}
    (model_dir / "tabpfn_report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    return report
