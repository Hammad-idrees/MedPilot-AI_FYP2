"""Phase 3: fits the context priors and the conformal answer sets on top of the Phase 2 core model.

  1. age/sex factors learned from the training cases; their strength chosen on DDXPlus validation cases (log loss)
  2. their effect measured on the DDXPlus test cases (with vs without, McNemar)
  3. conformal sets (LAC and APS, 90%) calibrated on the real validation cases; the method with the smaller sets kept;
     coverage checked on the real and the DDXPlus test cases

Saves models/diagnosis_v2/context.json, conformal.json and phase3_report.json.
"""
from __future__ import annotations

import json
import time
from pathlib import Path

import joblib
import numpy as np

from .. import conformal
from ..context import ContextPrior, learn_factors
from ..data.build import OUT_DIR as DATA_DIR
from ..data.diseases import DISEASE_IDS
from . import metrics
from .train_core import MODEL_DIR, REAL, load

STRENGTHS = [0.0, 0.25, 0.5, 0.75, 1.0]
ALPHA = 0.10


def _apply(p: np.ndarray, factors: np.ndarray) -> np.ndarray:
    q = p * factors
    return q / q.sum(axis=1, keepdims=True)


def reduced_cases(frame, seed: int) -> tuple[list[set], dict[int, list[set]]]:
    """The cases' symptom records, and copies cut down to 2 and to 3 of their symptoms (same draws for every model)."""
    from ..data.ddxplus import _expand
    from ..data.vocabulary import SYMPTOM_IDS

    rng = np.random.default_rng(seed)
    records = [set(np.array(SYMPTOM_IDS)[r.astype(bool)]) for r in frame[SYMPTOM_IDS].to_numpy()]
    cuts = {}
    for k in (2, 3):
        cut = []
        for r in records:
            pool = sorted(r - {"fever"}) or sorted(r)
            cut.append(_expand(set(rng.choice(pool, size=min(k, len(pool)), replace=False))))
        cuts[k] = cut
    return records, cuts


def _with_reduced(core, p_full: np.ndarray, y: np.ndarray, frame, seed: int) -> dict:
    """The cases as given, plus copies cut down to 2 and to 3 of their symptoms (re-predicted by the core model)."""
    from .core import to_matrix

    records, cuts = reduced_cases(frame, seed)
    ps, ys, buckets = [p_full], [y], [np.array([conformal.bucket(conformal.distinct(r)) for r in records])]
    for k in (2, 3):
        ps.append(core.predict_proba(to_matrix(cuts[k])))
        ys.append(y)
        buckets.append(np.array([conformal.bucket(conformal.distinct(c)) for c in cuts[k]]))
    return {"p": np.vstack(ps), "y": np.concatenate(ys), "bucket": np.concatenate(buckets)}


def _evaluate_rows(cases: dict, q_rows: np.ndarray, method: str) -> dict:
    """Coverage and size with a quantile per case, overall and per bucket."""
    out = {}
    for name, mask in [("all", np.ones(len(cases["y"]), bool))] + [(b, cases["bucket"] == b) for b in conformal.BUCKETS]:
        if not mask.any():
            continue
        idx = np.flatnonzero(mask)
        sizes, covered = [], []
        for i in idx:
            members = conformal.sets(cases["p"][i:i + 1], float(q_rows[i]), method)[0]
            sizes.append(len(members))
            covered.append(cases["y"][i] in members)
        sizes, covered = np.array(sizes), np.array(covered)
        out[name] = {"n": int(mask.sum()), "coverage": round(float(covered.mean()), 4), "mean_size": round(float(sizes.mean()), 3),
                     "single_disease_share": round(float((sizes == 1).mean()), 4),
                     "single_disease_accuracy": round(float(covered[sizes == 1].mean()), 4) if (sizes == 1).any() else None}
    return out


def fit(data_dir: Path = DATA_DIR, model_dir: Path = MODEL_DIR, log=print) -> dict:
    started = time.time()
    frames = load(data_dir)
    # the final model's predictions: the Phase 5 ensemble when it exists, else the Phase 2 core model
    use_ensemble = (model_dir / "ensemble.joblib").exists()
    pred = np.load(model_dir / ("ensemble_predictions.npz" if use_ensemble else "core_predictions.npz"))
    if list(pred["labels"]) != DISEASE_IDS or len(pred["validate_y"]) != len(frames["validate"]):
        raise ValueError("saved predictions do not match the dataset: retrain the models first")
    p_va, y_va, p_te, y_te = pred["validate_p"], pred["validate_y"], pred["test_p"], pred["test_y"]
    va, te = frames["validate"], frames["test"]

    # ---- 1. context priors
    learned = learn_factors(frames["train"])
    prior = ContextPrior(age=learned["age"], sex=learned["sex"])
    known_va = (va["source"] == "ddx").to_numpy()
    F_va = prior.matrix(va.loc[known_va, "age"], va.loc[known_va, "sex"])
    tried = []
    for s in STRENGTHS:
        q = _apply(p_va[known_va], F_va ** s)
        tried.append({"strength": s, "validate_log_loss": round(metrics.nll(q, y_va[known_va]), 4),
                      "validate_top1": round(float((q.argmax(axis=1) == y_va[known_va]).mean()), 4)})
        log(f"  {tried[-1]}")
    prior.strength = min(tried, key=lambda r: r["validate_log_loss"])["strength"]
    log(f"context strength {prior.strength}")

    # ---- 2. effect on the DDXPlus test cases (the ones with age and sex)
    known_te = (te["source"] == "ddx").to_numpy()
    F_te = prior.matrix(te.loc[known_te, "age"], te.loc[known_te, "sex"]) ** prior.strength
    without, with_context = p_te[known_te], _apply(p_te[known_te], F_te)
    y_known = y_te[known_te]
    context_effect = {
        "n": int(known_te.sum()),
        "without": {k: metrics.report(without, y_known, DISEASE_IDS)[k] for k in ("top1_accuracy", "top3_accuracy", "log_loss", "ece")},
        "with": {k: metrics.report(with_context, y_known, DISEASE_IDS)[k] for k in ("top1_accuracy", "top3_accuracy", "log_loss", "ece")},
        "mcnemar_with_vs_without": metrics.mcnemar(with_context.argmax(axis=1) == y_known, without.argmax(axis=1) == y_known),
    }

    # ---- 3. conformal sets on the real validation cases (Mondrian: one quantile per 2 / 3 / 4+ symptoms)
    core = joblib.load(model_dir / ("ensemble.joblib" if use_ensemble else "core.joblib"))
    real_va = va["source"].isin(REAL).to_numpy()
    real_te = te["source"].isin(REAL).to_numpy()
    p_te_final = p_te.copy()
    p_te_final[known_te] = with_context  # test cases as the pipeline would see them (real cases have no age/sex)
    cal = _with_reduced(core, p_va[real_va], y_va[real_va], va[real_va], seed=11)
    check = _with_reduced(core, p_te_final[real_te], y_te[real_te], te[real_te], seed=12)
    methods = {}
    for method in ("lac", "aps"):
        q_all = conformal.quantile(conformal.scores(cal["p"], cal["y"], method), ALPHA)
        q_by = {b: conformal.quantile(conformal.scores(cal["p"][cal["bucket"] == b], cal["y"][cal["bucket"] == b], method), ALPHA)
                for b in conformal.BUCKETS}
        q_rows = np.array([q_by[b] for b in check["bucket"]])
        methods[method] = {
            "q_by_bucket": {b: round(q, 6) for b, q in q_by.items()},
            "calibration_cases_by_bucket": {b: int((cal["bucket"] == b).sum()) for b in conformal.BUCKETS},
            "validate_real": _evaluate_rows(cal, np.array([q_by[b] for b in cal["bucket"]]), method),
            "test_real": _evaluate_rows(check, q_rows, method),
            "test_real_single_quantile": _evaluate_rows(check, np.full(len(check["y"]), q_all), method),
            "test_ddxplus": conformal.evaluate(p_te_final[known_te], y_te[known_te], q_by["4+"], method),
        }
        log(f"  {method}: {methods[method]['q_by_bucket']}, real test {methods[method]['test_real']['all']}")
    chosen = min(methods, key=lambda m: methods[m]["validate_real"]["all"]["mean_size"])  # chosen on validation only
    sets = conformal.ConformalSets(q=methods[chosen]["q_by_bucket"]["4+"], alpha=ALPHA, method=chosen,
                                   labels=list(DISEASE_IDS), q_by_bucket=methods[chosen]["q_by_bucket"])

    report = {
        "context": {"cases_used_for_factors": learned["cases_used"], "strength_grid": tried, "strength": prior.strength,
                    "test_effect_ddxplus": context_effect,
                    "season": "knowledge-based factors (not validated on data): " + ", ".join(sorted(prior.season))},
        "conformal": {"alpha": ALPHA, "target_coverage": 1 - ALPHA,
                      "calibrated_on": f"{int(real_va.sum())} real validation cases, plus copies cut to 2 and 3 symptoms",
                      "methods": methods, "chosen": chosen},
        "fitted_on": "ensemble" if use_ensemble else "core model",
        "seconds": round(time.time() - started, 1),
    }
    prior.save(model_dir / "context.json")
    (model_dir / "conformal.json").write_text(json.dumps({"q": sets.q, "alpha": sets.alpha, "method": sets.method,
                                                          "q_by_bucket": sets.q_by_bucket, "labels": sets.labels},
                                                         indent=1), encoding="utf-8")
    (model_dir / "phase3_report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    return report


def load_sets(model_dir: Path = MODEL_DIR, filename: str = "conformal.json") -> conformal.ConformalSets:
    data = json.loads((Path(model_dir) / filename).read_text(encoding="utf-8"))
    return conformal.ConformalSets(q=data["q"], alpha=data["alpha"], method=data["method"], labels=data["labels"],
                                   q_by_bucket=data.get("q_by_bucket"))
