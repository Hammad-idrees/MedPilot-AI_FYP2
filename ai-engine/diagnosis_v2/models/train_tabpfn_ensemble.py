"""Research mode: fits the XGBoost + logistic + TabPFN ensemble's conformal answer sets (no GPU needed).

Inputs (all saved earlier):
  tabpfn_report.json            TabPFN temperature and the four-member weights, both chosen on validation (eval_tabpfn)
  tabpfn_raw_predictions.npz    TabPFN on every validation and test case (offline comparison)
  tabpfn_cut_predictions.npz    TabPFN on the real validation/test cases cut to 2 and 3 symptoms (tabpfn_modal::calibrate)
  ensemble.joblib               the other members

Same protocol as Phase 3: LAC conformal sets, one quantile per 2 / 3 / 4+ symptoms, calibrated on the real validation
cases and their cut copies, checked on the real test cases and their cut copies and on the DDXPlus test cases.

Saves tabpfn_ensemble.json (temperature, weights), conformal_tabpfn.json and tabpfn_ensemble_report.json.
"""
from __future__ import annotations

import json
import time
from pathlib import Path

import joblib
import numpy as np

from .. import conformal
from ..data.diseases import DISEASE_IDS
from . import metrics
from .core import to_matrix
from .train_core import MODEL_DIR, REAL, load, xy
from .train_phase3 import ALPHA, _evaluate_rows, reduced_cases

METHOD = "lac"


def fit(model_dir: Path = MODEL_DIR, log=print) -> dict:
    started = time.time()
    model_dir = Path(model_dir)
    tab_report = json.loads((model_dir / "tabpfn_report.json").read_text(encoding="utf-8"))
    raw = np.load(model_dir / "tabpfn_raw_predictions.npz")
    cut_raw = np.load(model_dir / "tabpfn_cut_predictions.npz")
    ens = joblib.load(model_dir / "ensemble.joblib")
    t = float(tab_report["temperature"])
    weights = {k: float(v) for k, v in tab_report["weights_with_tabpfn"].items()}

    def tab(p):
        return metrics.temper(np.clip(p, 1e-9, 1), t)

    def combine(present: np.ndarray, tab_p: np.ndarray) -> np.ndarray:
        """The research ensemble, as the pipeline combines it: weighted average, renormalised."""
        probas = {**ens.member_probas(present), "tabpfn": tab_p}
        total = sum(weights.get(n, 0.0) for n in probas)
        p = sum(weights.get(n, 0.0) * q for n, q in probas.items()) / total
        return p / p.sum(axis=1, keepdims=True)

    frames = load()
    cases = {}
    for split, seed in (("validate", 11), ("test", 12)):
        frame = frames[split]
        X, y = xy(frame)
        real = frame["source"].isin(REAL).to_numpy()
        records, cuts = reduced_cases(frame[real], seed)
        ps = [combine(X[real], tab(raw[f"{split}_p"][real]))]
        ys, buckets = [y[real]], [np.array([conformal.bucket(conformal.distinct(r)) for r in records])]
        for k in (2, 3):
            ps.append(combine(to_matrix(cuts[k]), tab(cut_raw[f"{split}_{k}"])))
            ys.append(y[real])
            buckets.append(np.array([conformal.bucket(conformal.distinct(c)) for c in cuts[k]]))
        cases[split] = {"p": np.vstack(ps), "y": np.concatenate(ys), "bucket": np.concatenate(buckets)}
        if split == "test":
            ddx = ~real
            cases["test_ddxplus"] = (combine(X[ddx], tab(raw["test_p"][ddx])), y[ddx])

    cal, check = cases["validate"], cases["test"]
    q_by = {b: conformal.quantile(conformal.scores(cal["p"][cal["bucket"] == b], cal["y"][cal["bucket"] == b], METHOD), ALPHA)
            for b in conformal.BUCKETS}
    p_ddx, y_ddx = cases["test_ddxplus"]
    report = {
        "members": "xgboost + logistic + tabpfn (knowledge model weight 0)",
        "weights": weights, "tabpfn_temperature": t, "method": METHOD, "alpha": ALPHA,
        "q_by_bucket": {b: round(q, 6) for b, q in q_by.items()},
        "calibration_cases_by_bucket": {b: int((cal["bucket"] == b).sum()) for b in conformal.BUCKETS},
        "validate_real": _evaluate_rows(cal, np.array([q_by[b] for b in cal["bucket"]]), METHOD),
        "test_real": _evaluate_rows(check, np.array([q_by[b] for b in check["bucket"]]), METHOD),
        "test_ddxplus": conformal.evaluate(p_ddx, y_ddx, q_by["4+"], METHOD),
        "licence": "TabPFN-3 weights: non-commercial research/evaluation only (TABPFN-3 License v1.0)",
        "seconds": round(time.time() - started, 1),
    }
    normal = json.loads((model_dir / "phase3_report.json").read_text(encoding="utf-8"))["conformal"]
    report["normal_ensemble_test_real"] = normal["methods"][normal["chosen"]]["test_real"]  # for comparison
    log(f"q_by_bucket {report['q_by_bucket']}")
    log(f"real test with TabPFN: {report['test_real']['all']}")
    log(f"real test without:     {report['normal_ensemble_test_real']['all']}")

    (model_dir / "tabpfn_ensemble.json").write_text(json.dumps({"temperature": t, "weights": weights,
                                                                "context_rows": 20_000}, indent=1), encoding="utf-8")
    (model_dir / "conformal_tabpfn.json").write_text(json.dumps({"q": q_by["4+"], "alpha": ALPHA, "method": METHOD,
                                                                 "q_by_bucket": q_by, "labels": list(DISEASE_IDS)},
                                                                indent=1), encoding="utf-8")
    (model_dir / "tabpfn_ensemble_report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    return report
