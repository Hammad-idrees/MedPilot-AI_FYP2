"""Phase 5: fits the knowledge and logistic models, chooses the ensemble weights, and measures everything on test.

  train     logistic regression (each C of a small grid); the knowledge model's frequency table
  validate  choose C, fit each member's temperature (real and DDXPlus cases 50/50), choose the ensemble weights
  test      each model alone vs the ensemble (McNemar against XGBoost alone), and accuracy by model agreement

Saves models/diagnosis_v2/ensemble.joblib, ensemble_predictions.npz (same layout as core_predictions.npz, so Phase 3's
conformal sets are re-fitted on it) and phase5_report.json.
"""
from __future__ import annotations

import json
import time
from pathlib import Path

import joblib
import numpy as np
from sklearn.linear_model import LogisticRegression

from ..data.build import OUT_DIR as DATA_DIR
from ..data.diseases import DISEASE_IDS
from ..data.vocabulary import SYMPTOM_IDS
from ..questioning import SymptomTable, learn_frequencies
from . import metrics
from .core import CoreModel
from .ensemble import MEMBERS, EnsembleModel, TemperedLogistic, agreement_table, simplex
from .knowledge import KnowledgeModel
from .train_core import MODEL_DIR, REAL, load, xy

C_GRID = [0.3, 1.0, 3.0]


def _score(p: np.ndarray, y: np.ndarray, real: np.ndarray) -> float:
    return (metrics.nll(p[real], y[real], True) + metrics.nll(p[~real], y[~real], True)) / 2


def _weights_50_50(real: np.ndarray) -> np.ndarray:
    return np.where(real, 0.5 / real.sum(), 0.5 / (~real).sum())


def fit(data_dir: Path = DATA_DIR, model_dir: Path = MODEL_DIR, log=print) -> dict:
    started = time.time()
    frames = load(data_dir)
    (X_tr, y_tr), (X_va, y_va), (X_te, y_te) = (xy(frames[s]) for s in ("train", "validate", "test"))
    real_tr, real_va, real_te = (frames[s]["source"].isin(REAL).to_numpy() for s in ("train", "validate", "test"))
    core: CoreModel = joblib.load(model_dir / "core.joblib")
    real_weight = core.params.get("real_weight", 1)
    w_va = _weights_50_50(real_va)

    # ---- knowledge model
    table = SymptomTable(freq=learn_frequencies(frames["train"]), diseases=list(DISEASE_IDS), symptoms=list(SYMPTOM_IDS))
    knowledge = KnowledgeModel(table)
    knowledge.temperature = metrics.fit_temperature(knowledge.predict_proba(X_va, raw=True), y_va, w_va)
    log(f"knowledge model temperature {knowledge.temperature:.3f}")

    # ---- logistic regression
    tried, best = [], None
    for C in C_GRID:
        t0 = time.time()
        model = LogisticRegression(C=C, max_iter=3000)
        model.fit(X_tr, y_tr, sample_weight=np.where(real_tr, real_weight, 1.0))
        raw = TemperedLogistic(model, 1.0, len(DISEASE_IDS)).predict_proba(X_va)
        row = {"C": C, "score": round(_score(raw, y_va, real_va), 4), "seconds": round(time.time() - t0, 1)}
        tried.append(row)
        log(f"  logistic {row}")
        if best is None or row["score"] < best[0]["score"]:
            best = (row, model)
    logistic = TemperedLogistic(best[1], 1.0, len(DISEASE_IDS))
    logistic.temperature = metrics.fit_temperature(logistic.predict_proba(X_va), y_va, w_va)

    # ---- members' validation probabilities, then the weights
    members = {"xgboost": core, "knowledge": knowledge, "logistic": logistic}
    ens = EnsembleModel(members=members, weights={}, labels=list(DISEASE_IDS), version=core.version.replace("core", "ensemble"))
    p_va = ens.member_probas(X_va)
    grid = []
    for w in simplex(0.1):
        weights = dict(zip(MEMBERS, w))
        ens.weights = weights
        grid.append({**{k: round(v, 1) for k, v in weights.items()}, "score": round(_score(ens.combine(p_va), y_va, real_va), 4)})
    chosen = min(grid, key=lambda r: r["score"])
    ens.weights = {m: chosen[m] for m in MEMBERS}
    log(f"ensemble weights {ens.weights} (validation score {chosen['score']})")

    # ---- test: measured once
    p_te = ens.member_probas(X_te)
    final_te = ens.combine(p_te)
    final_va = ens.combine(p_va)
    groups = {"all": np.ones(len(y_te), bool), "ddxplus": ~real_te, "real": real_te}
    per_model = {}
    for name, q in [*p_te.items(), ("ensemble", final_te)]:
        per_model[name] = {g: {k: metrics.report(q[m], y_te[m], DISEASE_IDS)[k]
                               for k in ("n", "top1_accuracy", "top3_accuracy", "balanced_accuracy", "log_loss", "ece")}
                           for g, m in groups.items()}
    right = {name: q.argmax(axis=1) == y_te for name, q in [*p_te.items(), ("ensemble", final_te)]}
    report = {
        "version": ens.version,
        "members": {"knowledge": {"temperature": round(knowledge.temperature, 4)},
                    "logistic": {"C_grid": tried, "C": best[0]["C"], "temperature": round(logistic.temperature, 4)},
                    "xgboost": {"temperature": round(core.temperature, 4), "params": core.params}},
        "weights": ens.weights,
        "weight_grid_best_10": sorted(grid, key=lambda r: r["score"])[:10],
        "single_member_scores": {m: next(r["score"] for r in grid if r[m] == 1.0) for m in MEMBERS},
        "test": per_model,
        "mcnemar_ensemble_vs_xgboost": {g: metrics.mcnemar(right["ensemble"][m], right["xgboost"][m]) for g, m in groups.items()},
        "agreement": {g: agreement_table({k: v[m] for k, v in p_te.items()}, final_te[m], y_te[m]) for g, m in groups.items()},
        "seconds": round(time.time() - started, 1),
    }
    ens.report = {"weights": ens.weights}
    joblib.dump(ens, model_dir / "ensemble.joblib")
    np.savez_compressed(model_dir / "ensemble_predictions.npz", validate_p=final_va, validate_y=y_va, test_p=final_te,
                        test_y=y_te, test_source=frames["test"]["source"].to_numpy(dtype=str), labels=np.array(DISEASE_IDS))
    (model_dir / "phase5_report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    return report
