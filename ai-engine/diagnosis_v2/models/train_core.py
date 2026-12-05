"""Phase 2: trains, calibrates and evaluates the core model on the official splits.

  train     fit XGBoost (each setting of a small grid, early stopping on validation)
  validate  choose the setting, fit the temperature, choose the abstention threshold (details below)
  test      measured once at the end: overall, by source, per disease, and against v1 (McNemar)

Saves models/diagnosis_v2/core.joblib, core_report.json and core_predictions.npz (validation and test probabilities,
which Phase 3's conformal sets are fitted and checked on).
"""
from __future__ import annotations

import hashlib
import json
import time
from datetime import date
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

from ..data.build import OUT_DIR as DATA_DIR
from ..data.diseases import DISEASE_IDS
from ..data.vocabulary import SYMPTOM_IDS
from . import metrics
from .core import CoreModel, make_xgb

ROOT = Path(__file__).resolve().parents[2]
MODEL_DIR = ROOT / "models" / "diagnosis_v2"
# real_weight: training weight of the real cases (Kaggle sentences and rows) against the 2,000-per-disease DDXPlus and
# synthetic ones. Without it the model fits the DDXPlus style of case and reads real sentences worse (validation top-1
# on real cases 0.77 at weight 1, 0.82 at 20). min_child_weight 5 was worse than 1 at every depth in the first run.
GRID = [{"max_depth": d, "min_child_weight": 1, "real_weight": w} for d in (6, 8) for w in (1, 5, 20)]
REAL = ["s2d", "itachi"]
MAX_TREES, EARLY_STOP = 2000, 30
ABSTAIN_TARGET_ACCURACY, ABSTAIN_MIN_COVERAGE = 0.80, 0.65  # as v1
KAGGLE_ONLY = ["dengue", "malaria", "typhoid", "viral_hepatitis", "uti", "gastroenteritis", "chickenpox", "peptic_ulcer",
               "migraine", "fungal_infection", "diabetes"]


def load(data_dir: Path = DATA_DIR) -> dict[str, pd.DataFrame]:
    return {s: pd.read_parquet(data_dir / f"{s}.parquet") for s in ("train", "validate", "test")}


def xy(frame: pd.DataFrame) -> tuple[np.ndarray, np.ndarray]:
    index = {d: i for i, d in enumerate(DISEASE_IDS)}
    return frame[SYMPTOM_IDS].to_numpy(dtype=np.float32), frame["label"].map(index).to_numpy(dtype=int)


def _version(data_dir: Path) -> str:
    digest = hashlib.sha1((data_dir / "summary.json").read_bytes()).hexdigest()[:8]
    return f"v2-core-{date.today().isoformat()}-{digest}"


def compare_with_v1(test: pd.DataFrame, p_v2: np.ndarray, y: np.ndarray, v1_dir: Path) -> dict | None:
    """v1 vs v2 on the test cases of v1's 19 diseases. v1 sees the same cases through its own symptom columns."""
    path = v1_dir / "diagnosis.joblib"
    if not path.exists():
        return None
    from diagnosis_engine.vocabulary import DISEASE_IDS as V1_DISEASES
    from diagnosis_engine.vocabulary import SYMPTOM_IDS as V1_SYMPTOMS

    artifact = joblib.load(path)
    mask = test["label"].isin(V1_DISEASES).to_numpy()
    sub = test[mask]
    p_v1 = artifact["model"].predict_proba(sub[V1_SYMPTOMS].to_numpy(dtype=np.float64))
    y_v1 = sub["label"].map({d: i for i, d in enumerate(V1_DISEASES)}).to_numpy()
    v1_right = p_v1.argmax(axis=1) == y_v1
    v2_right = p_v2[mask].argmax(axis=1) == y[mask]
    # v2 limited to v1's 19 diseases, to compare on equal terms (v2 normally chooses among 30, a harder task)
    cols = [DISEASE_IDS.index(d) for d in V1_DISEASES]
    v2_19 = p_v2[mask][:, cols]
    v2_19_right = v2_19.argmax(axis=1) == y_v1
    by_source = {}
    for source in sorted(sub["source"].unique()):
        s = (sub["source"] == source).to_numpy()
        by_source[source] = {"n": int(s.sum()), "v1_top1": round(float(v1_right[s].mean()), 4),
                             "v2_top1_of_30": round(float(v2_right[s].mean()), 4),
                             "v2_top1_of_19": round(float(v2_19_right[s].mean()), 4)}
    return {
        "n": int(mask.sum()),
        "v1_version": artifact.get("version"),
        "v1_top1": round(float(v1_right.mean()), 4),
        "v2_top1_of_30": round(float(v2_right.mean()), 4),
        "v2_top1_of_19": round(float(v2_19_right.mean()), 4),
        "mcnemar_v2_of_30_vs_v1": metrics.mcnemar(v2_right, v1_right),
        "mcnemar_v2_of_19_vs_v1": metrics.mcnemar(v2_19_right, v1_right),
        "by_source": by_source,
        "caution": "v1 was trained on 400 patients per disease from the DDXPlus TEST split and on all Kaggle rows, so "
                   "some of these test cases were in v1's training data: the comparison favours v1.",
    }


def train(data_dir: Path = DATA_DIR, model_dir: Path = MODEL_DIR, grid: list[dict] | None = None,
          v1_dir: Path | None = ROOT / "models", log=print) -> dict:
    started = time.time()
    frames = load(data_dir)
    (X_tr, y_tr), (X_va, y_va), (X_te, y_te) = (xy(frames[s]) for s in ("train", "validate", "test"))
    log(f"train {len(y_tr)}, validate {len(y_va)}, test {len(y_te)}; {X_tr.shape[1]} symptoms, {len(DISEASE_IDS)} diseases")

    real_tr = frames["train"]["source"].isin(REAL).to_numpy()
    real_va = frames["validate"]["source"].isin(REAL).to_numpy()
    # selection score: class-balanced log loss on real validation cases and on DDXPlus ones, averaged, so the easy
    # DDXPlus cases (96% of validation) do not decide alone
    tried, best = [], None
    for params in grid or GRID:
        t0 = time.time()
        xgb_params = {k: v for k, v in params.items() if k != "real_weight"}
        model = make_xgb(n_estimators=MAX_TREES, early_stopping_rounds=EARLY_STOP, **xgb_params)
        model.fit(X_tr, y_tr, sample_weight=np.where(real_tr, params["real_weight"], 1.0), eval_set=[(X_va, y_va)], verbose=False)
        p_va = model.predict_proba(X_va)
        real_bll = metrics.nll(p_va[real_va], y_va[real_va], True)
        ddx_bll = metrics.nll(p_va[~real_va], y_va[~real_va], True)
        row = {**params, "trees": int(model.best_iteration) + 1, "score": round((real_bll + ddx_bll) / 2, 4),
               "real_balanced_log_loss": round(real_bll, 4), "ddx_balanced_log_loss": round(ddx_bll, 4),
               "real_top1": round(float((p_va[real_va].argmax(axis=1) == y_va[real_va]).mean()), 4),
               "ddx_top1": round(float((p_va[~real_va].argmax(axis=1) == y_va[~real_va]).mean()), 4),
               "seconds": round(time.time() - t0, 1)}
        tried.append(row)
        log(f"  {row}")
        if best is None or row["score"] < best[0]["score"]:
            best = (row, model)
    chosen, booster = best

    # temperature: real and DDXPlus validation cases weigh the same in total
    p_va_raw = booster.predict_proba(X_va)
    weights = np.where(real_va, 0.5 / real_va.sum(), 0.5 / (~real_va).sum())
    temperature = metrics.fit_temperature(p_va_raw, y_va, weights)
    p_va = metrics.temper(p_va_raw, temperature)
    # abstention threshold: chosen on the real validation cases, the ones like the app's patients
    curve = metrics.abstention_curve(p_va[real_va], y_va[real_va])
    threshold = metrics.choose_threshold(curve, ABSTAIN_TARGET_ACCURACY, ABSTAIN_MIN_COVERAGE)
    core = CoreModel(booster=booster, temperature=temperature, threshold=float(threshold["threshold"]),
                     params={k: chosen[k] for k in ("max_depth", "min_child_weight", "real_weight", "trees")},
                     version=_version(data_dir))
    log(f"chosen {core.params}, temperature {temperature:.3f}, threshold {core.threshold}")

    # ---- test: measured once
    test = frames["test"]
    p_te = core.predict_proba(X_te)
    groups = {
        "all": np.ones(len(y_te), bool),
        "ddxplus": (test["source"] == "ddx").to_numpy(),
        "real_text_s2d": (test["source"] == "s2d").to_numpy(),
        "itachi": (test["source"] == "itachi").to_numpy(),
        "kaggle_only_diseases": test["label"].isin(KAGGLE_ONLY).to_numpy(),
    }
    by_group = {g: metrics.report(p_te[m], y_te[m], DISEASE_IDS) for g, m in groups.items() if m.any()}
    answered = p_te.max(axis=1) >= core.threshold
    real_te = test["source"].isin(REAL).to_numpy()
    importance = sorted(zip(SYMPTOM_IDS, booster.feature_importances_.tolist()), key=lambda x: -x[1])[:20]

    report = {
        "version": core.version,
        "trained_on": date.today().isoformat(),
        "data": {s: int(len(f)) for s, f in frames.items()},
        "features": f"symptoms only ({len(SYMPTOM_IDS)}); history and age/sex left out to avoid a data-source shortcut",
        "grid": tried,
        "chosen": core.params,
        # real and DDXPlus validation cases weigh the same in the temperature fit: real cases get better calibrated,
        # the easy DDXPlus ones become slightly under-confident (shown here, not hidden)
        "calibration": {"temperature": round(temperature, 4), "weighting": "real and DDXPlus validation cases 50/50",
                        **{f"validate_ece_{group}_{when}": round(metrics.ece(q[m], y_va[m])[0], 4)
                           for group, m in (("real", real_va), ("ddx", ~real_va))
                           for when, q in (("before", p_va_raw), ("after", p_va))}},
        "abstention": {**threshold, "chosen_on": "real validation cases",
                       "test_real_coverage": round(float(answered[real_te].mean()), 4),
                       "test_real_accuracy_answered": round(float((p_te.argmax(axis=1) == y_te)[answered & real_te].mean()), 4),
                       "test_coverage": round(float(answered.mean()), 4),
                       "test_accuracy_answered": round(float((p_te.argmax(axis=1) == y_te)[answered].mean()), 4)},
        "test": by_group,
        "versus_v1": compare_with_v1(test, p_te, y_te, v1_dir) if v1_dir else None,
        "top_symptoms_by_gain": [{"symptom": s, "importance": round(v, 4)} for s, v in importance],
        "seconds": round(time.time() - started, 1),
    }
    model_dir.mkdir(parents=True, exist_ok=True)
    joblib.dump(core, model_dir / "core.joblib")
    (model_dir / "core_report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    np.savez_compressed(model_dir / "core_predictions.npz", validate_p=p_va, validate_y=y_va, test_p=p_te, test_y=y_te,
                        test_source=test["source"].to_numpy(dtype=str), labels=np.array(DISEASE_IDS))
    return report
