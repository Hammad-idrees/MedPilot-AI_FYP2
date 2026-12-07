"""Class-conditional split conformal prediction, score s = 1 - p_c(x)."""
from __future__ import annotations

import math

import numpy as np


def _q(scores: np.ndarray, alpha: float) -> float:
    n = len(scores)
    k = math.ceil((n + 1) * (1 - alpha))
    if n == 0 or k > n:
        return math.inf
    return float(np.sort(scores)[k - 1])


def fit_thresholds(P: np.ndarray, y: np.ndarray, alpha: float = 0.10, min_n: int = 10, rare_mode: str = "inf"):
    """Per-disease thresholds from calibration probabilities P (n,C) and labels y.
    Diseases with fewer than ``min_n`` calibration patients share one pooled threshold
    (pooled scores of all such diseases).  Returns (thresholds (C,), pooled_classes list)."""
    C = P.shape[1]
    scores = 1.0 - P[np.arange(len(y)), y]
    q = np.full(C, np.nan)
    rare = []
    for c in range(C):
        sc = scores[y == c]
        if len(sc) >= min_n:
            q[c] = _q(sc, alpha)
        else:
            rare.append(c)
    if rare and rare_mode == "inf":
        q[rare] = math.inf  # too few calibration patients: disease is on every list (spec)
    elif rare:
        pool = scores[np.isin(y, rare)]
        qp = _q(pool, alpha) if len(pool) >= min_n else _q(scores, alpha)
        q[rare] = qp
    return q, rare


def predict_sets(P: np.ndarray, q: np.ndarray, ensure_nonempty: bool = False) -> np.ndarray:
    """Boolean (n,C): disease c in set iff 1 - p_c <= q_c.  With ``ensure_nonempty`` an empty set gets the
    top-1 disease (only ever adds members, so coverage cannot drop)."""
    sets = (1.0 - P) <= q[None, :]
    if ensure_nonempty:
        empty = ~sets.any(1)
        sets[np.where(empty)[0], P[empty].argmax(1)] = True
    return sets


def clopper_pearson(k: int, n: int, level: float = 0.95) -> tuple[float, float]:
    from scipy.stats import beta
    a = (1 - level) / 2
    lo = 0.0 if k == 0 else float(beta.ppf(a, k, n - k + 1))
    hi = 1.0 if k == n else float(beta.ppf(1 - a, k + 1, n - k))
    return lo, hi


def set_metrics(sets: np.ndarray, y: np.ndarray, names: list[str], min_n_worst: int = 5) -> dict:
    n, C = sets.shape
    hit = sets[np.arange(n), y]
    per, counts, ci = {}, {}, {}
    for c in range(C):
        m = y == c
        counts[names[c]] = int(m.sum())
        per[names[c]] = float(hit[m].mean()) if m.any() else None
        ci[names[c]] = list(clopper_pearson(int(hit[m].sum()), int(m.sum()))) if m.any() else None
    eligible = {k: v for k, v in per.items() if v is not None and counts[k] >= min_n_worst}
    worst_name = min(eligible, key=eligible.get) if eligible else None
    size = sets.sum(1)
    return {
        "overall_coverage": float(hit.mean()),
        "worst_disease_coverage": eligible[worst_name] if worst_name else None,
        "worst_disease_name": worst_name,
        "mean_list_length": float(size.mean()),
        "singleton_rate": float((size == 1).mean()),
        "empty_set_rate": float((size == 0).mean()),
        "n_diseases_ci_excludes_target": int(sum(1 for v in ci.values() if v is not None and v[1] < 0.90)),
        "coverage_ci95_per_disease": ci,
        "coverage_per_disease": per,
        "n_per_disease": counts,
    }
