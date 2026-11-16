"""Metrics and the evaluation protocol.

Main estimate: nested cross-validation over the Symptom2Disease cases (the itachi profiles are always in training,
because each itachi disease is essentially one symptom list and splitting it would put near-copies on both sides).
The inner loop chooses the model family, its settings and the calibration method using only the outer training
part; the outer test part is scored once. Tuberculosis and gastroenteritis exist only in itachi, so they are scored
separately by a profile-recovery test, which is optimistic and labelled as such.
"""
from __future__ import annotations

import math

import numpy as np
import pandas as pd
from scipy.stats import binomtest
from sklearn.metrics import confusion_matrix, f1_score
from sklearn.model_selection import StratifiedKFold

from scipy.optimize import minimize_scalar

import time

from joblib import Parallel, delayed

from .modeling import (CALIBRATIONS, DEFAULT_PARAMS, FAMILIES, SHIFT_TEMPERATURE, SINGLE_FAMILIES, Settings, add_confusers, augment,
                       build, aligned_proba, fit_model, fit_models, row_sets, sample_subset, symptom_pools, temper, to_matrix)
from .vocabulary import DISEASE_IDS

EPS = 1e-12
ROBUSTNESS_K = [2, 3, 4, 6]
VALIDATION_K = 3  # model selection also scores the held-out cases reduced to this many symptoms


# ---------------------------------------------------------------- metrics

def _indices(y: np.ndarray) -> np.ndarray:
    return np.array([DISEASE_IDS.index(v) for v in y])


def log_loss(p: np.ndarray, y: np.ndarray) -> float:
    return float(-np.mean(np.log(np.clip(p[np.arange(len(y)), _indices(y)], EPS, 1))))


def brier(p: np.ndarray, y: np.ndarray) -> float:
    onehot = np.zeros_like(p)
    onehot[np.arange(len(y)), _indices(y)] = 1
    return float(np.mean(np.sum((p - onehot) ** 2, axis=1)))


def reliability(p: np.ndarray, y: np.ndarray, bins: int = 10) -> tuple[float, list[dict]]:
    """Expected calibration error of the top prediction, and the points of the reliability diagram."""
    confidence = p.max(axis=1)
    correct = (p.argmax(axis=1) == _indices(y)).astype(float)
    edges = np.linspace(0, 1, bins + 1)
    ece, rows = 0.0, []
    for low, high in zip(edges[:-1], edges[1:]):
        mask = (confidence > low) & (confidence <= high) if low > 0 else (confidence >= low) & (confidence <= high)
        if mask.any():
            gap = abs(confidence[mask].mean() - correct[mask].mean())
            ece += mask.mean() * gap
            rows.append({"range": [round(low, 2), round(high, 2)], "n": int(mask.sum()),
                         "confidence": round(float(confidence[mask].mean()), 4), "accuracy": round(float(correct[mask].mean()), 4)})
    return float(ece), rows


def metrics(p: np.ndarray, y: np.ndarray, labels: list[str] | None = None) -> dict:
    labels = labels or sorted(set(y), key=DISEASE_IDS.index)
    y_idx = _indices(y)
    top1 = p.argmax(axis=1)
    top3 = np.argsort(-p, axis=1)[:, :3]
    ece, bins = reliability(p, y)
    predicted = np.array(DISEASE_IDS)[top1]
    return {
        "n": int(len(y)),
        "top1_accuracy": round(float((top1 == y_idx).mean()), 4),
        "top3_accuracy": round(float(np.mean([y_idx[i] in top3[i] for i in range(len(y))])), 4),
        "macro_f1": round(float(f1_score(y, predicted, labels=labels, average="macro", zero_division=0)), 4),
        "log_loss": round(log_loss(p, y), 4),
        "brier": round(brier(p, y), 4),
        "ece": round(ece, 4),
        "reliability": bins,
        "per_disease_recall": {
            d: round(float((top1[y_idx == DISEASE_IDS.index(d)] == DISEASE_IDS.index(d)).mean()), 4)
            for d in labels if (y_idx == DISEASE_IDS.index(d)).any()
        },
    }


def confusion(p: np.ndarray, y: np.ndarray) -> dict:
    present = sorted(set(y), key=DISEASE_IDS.index)
    predicted = np.array(DISEASE_IDS)[p.argmax(axis=1)]
    columns = sorted(set(present) | set(predicted), key=DISEASE_IDS.index)
    matrix = confusion_matrix(y, predicted, labels=columns)
    return {"rows": present, "columns": columns, "matrix": [list(map(int, matrix[columns.index(r)])) for r in present]}


def mcnemar(correct_a: np.ndarray, correct_b: np.ndarray) -> dict:
    """Exact McNemar test on paired right/wrong outcomes: are the two models' error rates different?"""
    b = int(np.sum(correct_a & ~correct_b))  # A right, B wrong
    c = int(np.sum(~correct_a & correct_b))
    p_value = 1.0 if b + c == 0 else float(binomtest(b, b + c, 0.5).pvalue)
    return {"a_right_b_wrong": b, "a_wrong_b_right": c, "p_value": round(p_value, 6), "significant_at_0_05": p_value < 0.05}


def fit_temperature(p: np.ndarray, y: np.ndarray) -> float:
    """The temperature that best calibrates these predictions (log loss), between 0.5 and 10."""
    idx = _indices(y)

    def nll(log_t: float) -> float:
        q = temper(p, float(np.exp(log_t)))
        return -float(np.mean(np.log(np.clip(q[np.arange(len(idx)), idx], EPS, 1))))

    return float(np.exp(minimize_scalar(nll, bounds=(np.log(0.5), np.log(10)), method="bounded").x))


def abstention_curve(p: np.ndarray, y: np.ndarray) -> list[dict]:
    confidence = p.max(axis=1)
    correct = p.argmax(axis=1) == _indices(y)
    rows = []
    for t in np.round(np.arange(0.0, 0.951, 0.05), 2):
        answered = confidence >= t
        rows.append({"threshold": float(t), "coverage": round(float(answered.mean()), 4),
                     "accuracy_answered": round(float(correct[answered].mean()), 4) if answered.any() else None})
    return rows


def choose_threshold(curve: list[dict], target: float, min_coverage: float) -> dict:
    """Lowest confidence threshold whose answered cases reach the target accuracy while still answering enough."""
    for row in curve:
        if row["accuracy_answered"] is not None and row["accuracy_answered"] >= target and row["coverage"] >= min_coverage:
            return {**row, "target_accuracy": target, "met": True}
    best = max((r for r in curve if r["coverage"] >= min_coverage and r["accuracy_answered"] is not None),
               key=lambda r: r["accuracy_answered"])
    return {**best, "target_accuracy": target, "met": False}


# ---------------------------------------------------------------- tuning

def _sparse(frame: pd.DataFrame, k: int, rng: np.random.Generator) -> tuple[np.ndarray, np.ndarray]:
    sets = [sample_subset(s, k, rng) for s in row_sets(frame)]
    return to_matrix(sets), frame["label"].to_numpy()


def _noisy(frame: pd.DataFrame, k: int, pools: dict, rng: np.random.Generator, n: int = 1) -> tuple[np.ndarray, np.ndarray]:
    """k of each case's symptoms plus n symptoms typical of other diseases: the overlapping picture real patients show."""
    sets = [add_confusers(sample_subset(s, k, rng), label, pools, n, rng) for s, label in zip(row_sets(frame), frame["label"])]
    return to_matrix(sets), frame["label"].to_numpy()


def _raw(frame: pd.DataFrame) -> tuple[np.ndarray, np.ndarray]:
    return to_matrix(row_sets(frame)), frame["label"].to_numpy()


def tune(train: pd.DataFrame, settings: Settings, seed: int) -> dict:
    """Inner cross-validation: best settings per family, best calibration per family, and the overall winner.

    Scored by log loss on held-out Symptom2Disease cases: as the patients wrote them, reduced to 3 symptoms, and reduced to
    3 symptoms plus one typical of another disease (two draws each), because doctors type only a few symptoms and real
    presentations overlap.
    """
    s2d = train[train["source"] == "s2d"]
    itachi = train[train["source"] != "s2d"]
    folds = list(StratifiedKFold(n_splits=settings.inner_folds, shuffle=True, random_state=seed).split(s2d, s2d["label"]))
    validation = []
    for k, (tr, va) in enumerate(folds):
        rng = np.random.default_rng(seed + 500 + k)
        pools = symptom_pools(pd.concat([itachi, s2d.iloc[tr]]))
        parts = [_raw(s2d.iloc[va])] + [_sparse(s2d.iloc[va], VALIDATION_K, rng) for _ in range(2)] + \
                [_noisy(s2d.iloc[va], VALIDATION_K, pools, rng, n) for n in (1, 2)]
        validation.append((np.vstack([X for X, _ in parts]), np.concatenate([y for _, y in parts])))

    def score(family: str, params: dict, methods: list[str], ensemble_params: dict | None = None) -> dict[str, float]:
        losses: dict[str, list] = {m: [] for m in methods}
        for k, (tr, va) in enumerate(folds):
            part = pd.concat([itachi, s2d.iloc[tr]])
            models = fit_models(part, family, params, methods, settings, seed + 17 * k, ensemble_params)
            Xv, yv = validation[k]
            for m, model in models.items():
                losses[m].append(log_loss(model.predict_proba(Xv), yv))
        return {m: float(np.mean(v)) for m, v in losses.items()}

    # every (family, settings) pair is independent, so they can run at the same time (tune_jobs > 1 for the final model)
    run = Parallel(n_jobs=settings.tune_jobs) if settings.tune_jobs > 1 else None

    def score_many(jobs: list[tuple]) -> list[dict[str, float]]:
        if run is None:
            return [score(*job) for job in jobs]
        return run(delayed(score)(*job) for job in jobs)

    best_params: dict[str, dict] = {}
    search: dict[str, list] = {}
    grid_jobs = [(family, params, ["none"]) for family in SINGLE_FAMILIES for params in settings.grids[family]]
    grid_scores = score_many(grid_jobs)
    for family in SINGLE_FAMILIES:
        results = [(s["none"], job[1]) for job, s in zip(grid_jobs, grid_scores) if job[0] == family]
        search[family] = [{"params": p, "log_loss": round(s, 4)} for s, p in results]
        best_params[family] = min(results, key=lambda r: r[0])[1]
    # the two ensembles are built from the tuned single models
    ensemble_params = {f: best_params[f] for f in SINGLE_FAMILIES}

    calibration_scores: dict[str, dict] = {}
    choice: dict[str, dict] = {}
    all_scores = score_many([(family, best_params.get(family, {}), CALIBRATIONS, ensemble_params) for family in FAMILIES])
    for family, scores in zip(FAMILIES, all_scores):
        params = best_params.get(family, {})
        calibration_scores[family] = {c: round(s, 4) for c, s in scores.items()}
        best_c = min(scores, key=scores.get)
        choice[family] = {"params": params, "calibration": best_c, "log_loss": scores[best_c]}
    winner = min(FAMILIES, key=lambda f: choice[f]["log_loss"])
    return {"choice": choice, "winner": winner, "ensemble_params": ensemble_params, "grid_search": search,
            "calibration_search": calibration_scores}


def fit_choice(frame: pd.DataFrame, tuned: dict, family: str, settings: Settings, seed: int):
    c = tuned["choice"][family]
    return fit_model(frame, family, c["params"], c["calibration"], settings, seed, tuned["ensemble_params"])


# ---------------------------------------------------------------- protocol

def _outer_fold(fold: int, tr: np.ndarray, te: np.ndarray, s2d: pd.DataFrame, itachi: pd.DataFrame, settings: Settings, seed: int) -> dict:
    """One outer fold: tune on the training part, then score every family and the chosen one on the held-out part."""
    rng = np.random.default_rng(seed + 99 + fold)
    train = pd.concat([itachi, s2d.iloc[tr]])
    tuned = tune(train, settings, seed + 31 * fold)
    Xt, _ = _raw(s2d.iloc[te])
    out = {"te": te, "family_p": {}, "timing": {}}
    models = {}
    for f in FAMILIES:
        started = time.perf_counter()
        models[f] = fit_choice(train, tuned, f, settings, seed + 31 * fold)
        fitted = time.perf_counter()
        out["family_p"][f] = models[f].predict_proba(Xt)
        out["timing"][f] = {"fit_seconds": fitted - started, "predict_ms_per_case": 1000 * (time.perf_counter() - fitted) / len(te)}
    winner = models[tuned["winner"]]
    pools = symptom_pools(train)
    out["robust"] = {k: [] for k in ROBUSTNESS_K}
    out["overlap"] = {k: [] for k in ROBUSTNESS_K}
    for k in ROBUSTNESS_K:
        for _ in range(settings.robustness_draws):
            Xk, yk = _sparse(s2d.iloc[te], k, rng)
            out["robust"][k].append((winner.predict_proba(Xk), yk))
            # the same, plus one symptom typical of another disease (overlapping presentation)
            Xo, yo = _noisy(s2d.iloc[te], k, pools, rng)
            out["overlap"][k].append((winner.predict_proba(Xo), yo))
    # the hardest simulated entries: 2 symptoms plus 2 of other diseases (used to report the data-fitted temperature)
    Xh, yh = _noisy(s2d.iloc[te], 2, pools, rng, 2)
    out["hard"] = (winner.predict_proba(Xh), yh)
    Xp, yp = _sparse(itachi, 3, rng)
    out["profile"] = (winner.predict_proba(Xp), yp)
    out["fold"] = {"fold": fold + 1, "winner": tuned["winner"],
                   "choice": {f: {"params": c["params"], "calibration": c["calibration"], "inner_log_loss": round(c["log_loss"], 4)}
                              for f, c in tuned["choice"].items()}}
    return out


def nested_evaluation(frame: pd.DataFrame, settings: Settings, seed: int = 7) -> dict:
    s2d = frame[frame["source"] == "s2d"].reset_index(drop=True)
    itachi = frame[frame["source"] != "s2d"].reset_index(drop=True)
    outer = StratifiedKFold(n_splits=settings.outer_folds, shuffle=True, random_state=seed)
    n = len(s2d)
    # the outer folds are independent, so they run at the same time (each model uses one thread)
    # verbose: joblib prints "Done k out of n" as each outer fold finishes, so a long run shows its progress
    results = Parallel(n_jobs=settings.parallel_folds, verbose=5 if settings.parallel_folds > 1 else 0)(
        delayed(_outer_fold)(fold, tr, te, s2d, itachi, settings, seed) for fold, (tr, te) in enumerate(outer.split(s2d, s2d["label"]))
    )
    family_p = {f: np.zeros((n, len(DISEASE_IDS))) for f in FAMILIES}
    selected_p = np.zeros((n, len(DISEASE_IDS)))
    robust = {k: {"p": [], "y": []} for k in ROBUSTNESS_K}
    overlap = {k: {"p": [], "y": []} for k in ROBUSTNESS_K}
    hard, profile, folds = {"p": [], "y": []}, {"p": [], "y": []}, []
    timing = {f: {"fit_seconds": [], "predict_ms_per_case": []} for f in FAMILIES}
    for r in results:
        te = r["te"]
        for f in FAMILIES:
            family_p[f][te] = r["family_p"][f]
            for key in ("fit_seconds", "predict_ms_per_case"):
                timing[f][key].append(r["timing"][f][key])
        selected_p[te] = r["family_p"][r["fold"]["winner"]]
        for k in ROBUSTNESS_K:
            for p, yk in r["robust"][k]:
                robust[k]["p"].append(p)
                robust[k]["y"].append(yk)
            for p, yo in r["overlap"][k]:
                overlap[k]["p"].append(p)
                overlap[k]["y"].append(yo)
        hard["p"].append(r["hard"][0])
        hard["y"].append(r["hard"][1])
        profile["p"].append(r["profile"][0])
        profile["y"].append(r["profile"][1])
        folds.append(r["fold"])

    y = s2d["label"].to_numpy()
    y_idx = _indices(y)
    correct = {f: family_p[f].argmax(axis=1) == y_idx for f in FAMILIES}
    family_metrics = {f: {key: v for key, v in metrics(family_p[f], y).items() if key != "reliability"}
                         | {"fit_seconds": round(float(np.mean(timing[f]["fit_seconds"])), 2),
                            "predict_ms_per_case": round(float(np.mean(timing[f]["predict_ms_per_case"])), 3)}
                      for f in FAMILIES}
    # McNemar: the model with the best probabilities (lowest outer log loss) against every other one
    best = min(FAMILIES, key=lambda f: family_metrics[f]["log_loss"])
    robustness, with_overlap = {}, {}
    keys = ("n", "top1_accuracy", "top3_accuracy", "macro_f1", "ece", "log_loss")
    for k in ROBUSTNESS_K:
        m = metrics(np.vstack(robust[k]["p"]), np.concatenate(robust[k]["y"]))
        robustness[str(k)] = {key: m[key] for key in keys}
        o = metrics(np.vstack(overlap[k]["p"]), np.concatenate(overlap[k]["y"]))
        with_overlap[str(k)] = {key: o[key] for key in keys} | {"mean_top_probability": round(float(np.vstack(overlap[k]["p"]).max(axis=1).mean()), 4)}
    # The abstention threshold is set on what the doctor sees: realistic entries (3 symptoms plus one typical of another
    # disease), with the displayed (tempered) probabilities.
    p3, y3 = np.vstack(overlap[3]["p"]), np.concatenate(overlap[3]["y"])
    p3_shown = temper(p3, SHIFT_TEMPERATURE)
    curve = abstention_curve(p3_shown, y3)
    ph, yh = np.vstack(hard["p"]), np.concatenate(hard["y"])
    shown_3 = metrics(p3_shown, y3)
    tempering = {
        "shift_temperature": SHIFT_TEMPERATURE,
        "fitted_on_hardest_entries": round(fit_temperature(ph, yh), 3),
        "hardest_entries_n": int(len(yh)),
        "realistic_3_symptoms_calibrated": {key: with_overlap["3"][key] for key in ("ece", "log_loss", "mean_top_probability")},
        "realistic_3_symptoms_displayed": {"ece": shown_3["ece"], "log_loss": shown_3["log_loss"],
                                           "mean_top_probability": round(float(p3_shown.max(axis=1).mean()), 4),
                                           "top1_accuracy": shown_3["top1_accuracy"]},
    }
    pp, yp = np.vstack(profile["p"]), np.concatenate(profile["y"])
    return {
        "selected": {**metrics(selected_p, y), "confusion": confusion(selected_p, y)},
        "families": family_metrics,
        "mcnemar": {"best": best, "versus": {f: mcnemar(correct[best], correct[f]) for f in FAMILIES if f != best}},
        "robustness": robustness,
        "robustness_with_overlap": with_overlap,
        "tempering": tempering,
        "abstention": {"curve_realistic": curve},
        "profile_recovery_3_symptoms": {**{k: v for k, v in metrics(pp, yp).items() if k != "reliability"}, "optimistic": True},
        "folds": folds,
        "_selected_p": selected_p,
        "_y": y,
        "_curve_p": p3,
        "_curve_y": y3,
    }


def calibration_effect(frame: pd.DataFrame, family: str, params: dict, ensemble_params: dict, settings: Settings,
                       seed: int = 7) -> dict:
    """The same model with each calibration method, scored by outer cross-validation on Symptom2Disease."""
    s2d = frame[frame["source"] == "s2d"].reset_index(drop=True)
    itachi = frame[frame["source"] != "s2d"]
    outer = StratifiedKFold(n_splits=settings.outer_folds, shuffle=True, random_state=seed)
    out = {}
    p = {m: np.zeros((len(s2d), len(DISEASE_IDS))) for m in CALIBRATIONS}
    sparse_p: dict[str, list] = {m: [] for m in CALIBRATIONS}
    sparse_y: list = []
    rng = np.random.default_rng(seed + 5)
    for fold, (tr, te) in enumerate(outer.split(s2d, s2d["label"])):
        train = pd.concat([itachi, s2d.iloc[tr]])
        models = fit_models(train, family, params, CALIBRATIONS, settings, seed + 31 * fold, ensemble_params)
        # realistic entries made from the held-out cases (3 symptoms plus one of another disease): these spread over the
        # whole probability range, unlike the full sentences
        pools = symptom_pools(train)
        draws = [_noisy(s2d.iloc[te], 3, pools, rng) for _ in range(max(1, settings.robustness_draws))]
        sparse_y.extend(y for _, y in draws)
        for method, model in models.items():
            p[method][te] = model.predict_proba(_raw(s2d.iloc[te])[0])
            sparse_p[method].extend(model.predict_proba(X) for X, _ in draws)
    y_sparse = np.concatenate(sparse_y)
    for method in CALIBRATIONS:
        m = metrics(p[method], s2d["label"].to_numpy())
        s = metrics(np.vstack(sparse_p[method]), y_sparse)
        out[method] = {"log_loss": m["log_loss"], "brier": m["brier"], "ece": m["ece"], "top1_accuracy": m["top1_accuracy"],
                       "reliability": m["reliability"],
                       "realistic": {"n": s["n"], "log_loss": s["log_loss"], "brier": s["brier"], "ece": s["ece"],
                                          "top1_accuracy": s["top1_accuracy"], "reliability": s["reliability"]}}
    return out


def cross_dataset(frame: pd.DataFrame, settings: Settings, seed: int = 7) -> dict:
    """Train on one dataset, test on the other, with default settings (nothing tuned on the test dataset)."""
    rng = np.random.default_rng(seed)
    s2d = frame[frame["source"] == "s2d"]
    itachi = frame[frame["source"] == "itachi"]
    shared = sorted(set(s2d["label"]), key=DISEASE_IDS.index)
    out = {}
    for name, train, test in [("itachi_to_s2d", itachi, s2d), ("s2d_to_itachi", s2d, itachi[itachi["label"].isin(shared)])]:
        X, y = augment(train, settings.per_disease, np.random.default_rng(seed))
        res = {}
        for family in FAMILIES:
            est = build(family, DEFAULT_PARAMS.get(family, {}), settings).fit(X, y)
            Xt, yt = _raw(test)
            Xs, ys = _sparse(test, 3, rng)
            full, sparse = metrics(aligned_proba(est, Xt), yt), metrics(aligned_proba(est, Xs), ys)
            res[family] = {"as_written": {k: full[k] for k in ("n", "top1_accuracy", "top3_accuracy", "macro_f1")},
                           "three_symptoms": {k: sparse[k] for k in ("n", "top1_accuracy", "top3_accuracy", "macro_f1")}}
        out[name] = res
    return out


def holdout_test(model, test: pd.DataFrame, seed: int = 7) -> dict:
    """The final model on patients it never saw (the held-out DDXPlus patients): as recorded, and reduced to 3 symptoms."""
    if test is None or test.empty:
        return {}
    rng = np.random.default_rng(seed)
    X, y = _raw(test)
    Xs, ys = _sparse(test, 3, rng)
    full, sparse = metrics(model.calibrated_proba(X), y), metrics(model.calibrated_proba(Xs), ys)
    keep = ("n", "top1_accuracy", "top3_accuracy", "macro_f1", "log_loss", "ece", "per_disease_recall")
    return {"as_recorded": {k: full[k] for k in keep}, "three_symptoms": {k: sparse[k] for k in keep},
            "confusion": confusion(model.calibrated_proba(X), y)}


def finite(value):
    """JSON-safe copy (NaN and infinity become None)."""
    if isinstance(value, dict):
        return {k: finite(v) for k, v in value.items() if not str(k).startswith("_")}
    if isinstance(value, list):
        return [finite(v) for v in value]
    if isinstance(value, float) and (math.isnan(value) or math.isinf(value)):
        return None
    if isinstance(value, (np.floating, np.integer)):
        return finite(value.item())
    return value
