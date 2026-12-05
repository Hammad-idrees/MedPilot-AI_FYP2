"""Evaluation measures for any label set (v1's evaluation.py is tied to v1's 19 diseases).

p is an (n, k) probability matrix whose columns follow `labels`; y holds integer class indices.
"""
from __future__ import annotations

import numpy as np
from scipy.optimize import minimize_scalar
from scipy.stats import binomtest
from sklearn.metrics import f1_score

EPS = 1e-12


def temper(p: np.ndarray, temperature: float) -> np.ndarray:
    """Softens (T > 1) or sharpens (T < 1) probabilities: softmax(log p / T)."""
    z = np.log(np.clip(p, EPS, 1)) / temperature
    z -= z.max(axis=1, keepdims=True)
    q = np.exp(z)
    return q / q.sum(axis=1, keepdims=True)


def nll(p: np.ndarray, y: np.ndarray, balanced: bool = False, weights: np.ndarray | None = None) -> float:
    """Log loss; `balanced` averages per class first, so small classes count as much as large ones."""
    losses = -np.log(np.clip(p[np.arange(len(y)), y], EPS, 1))
    if balanced:
        return float(np.mean([losses[y == c].mean() for c in np.unique(y)]))
    return float(np.average(losses, weights=weights))


def fit_temperature(p: np.ndarray, y: np.ndarray, weights: np.ndarray | None = None) -> float:
    def loss(log_t: float) -> float:
        return nll(temper(p, float(np.exp(log_t))), y, weights=weights)

    return float(np.exp(minimize_scalar(loss, bounds=(np.log(0.25), np.log(10)), method="bounded").x))


def ece(p: np.ndarray, y: np.ndarray, bins: int = 10) -> tuple[float, list[dict]]:
    """Expected calibration error of the top prediction, and the reliability-diagram points."""
    confidence = p.max(axis=1)
    correct = (p.argmax(axis=1) == y).astype(float)
    edges = np.linspace(0, 1, bins + 1)
    total, rows = 0.0, []
    for low, high in zip(edges[:-1], edges[1:]):
        mask = (confidence > low) & (confidence <= high) if low > 0 else confidence <= high
        if mask.any():
            total += mask.mean() * abs(confidence[mask].mean() - correct[mask].mean())
            rows.append({"range": [round(float(low), 2), round(float(high), 2)], "n": int(mask.sum()),
                         "confidence": round(float(confidence[mask].mean()), 4),
                         "accuracy": round(float(correct[mask].mean()), 4)})
    return float(total), rows


def report(p: np.ndarray, y: np.ndarray, labels: list[str]) -> dict:
    top1 = p.argmax(axis=1)
    top3 = np.argsort(-p, axis=1)[:, :3]
    present = np.unique(y)
    recall = {labels[c]: round(float((top1[y == c] == c).mean()), 4) for c in present}
    error, bins = ece(p, y)
    return {
        "n": int(len(y)),
        "top1_accuracy": round(float((top1 == y).mean()), 4),
        "top3_accuracy": round(float((top3 == y[:, None]).any(axis=1).mean()), 4),
        "balanced_accuracy": round(float(np.mean(list(recall.values()))), 4),  # mean recall over the diseases present
        "macro_f1": round(float(f1_score(y, top1, labels=present, average="macro", zero_division=0)), 4),
        "log_loss": round(nll(p, y), 4),
        "ece": round(error, 4),
        "reliability": bins,
        "per_disease_recall": recall,
    }


def abstention_curve(p: np.ndarray, y: np.ndarray) -> list[dict]:
    confidence, correct = p.max(axis=1), p.argmax(axis=1) == y
    rows = []
    for t in np.round(np.arange(0.0, 0.951, 0.05), 2):
        answered = confidence >= t
        rows.append({"threshold": float(t), "coverage": round(float(answered.mean()), 4),
                     "accuracy_answered": round(float(correct[answered].mean()), 4) if answered.any() else None})
    return rows


def choose_threshold(curve: list[dict], target: float, min_coverage: float) -> dict:
    """Lowest threshold whose answered cases reach the target accuracy while still answering enough of them."""
    for row in curve:
        if row["accuracy_answered"] is not None and row["accuracy_answered"] >= target and row["coverage"] >= min_coverage:
            return {**row, "target_accuracy": target, "met": True}
    best = max((r for r in curve if r["coverage"] >= min_coverage and r["accuracy_answered"] is not None),
               key=lambda r: r["accuracy_answered"])
    return {**best, "target_accuracy": target, "met": False}


def mcnemar(correct_a: np.ndarray, correct_b: np.ndarray) -> dict:
    """Exact McNemar test on paired right/wrong outcomes."""
    b = int(np.sum(correct_a & ~correct_b))
    c = int(np.sum(~correct_a & correct_b))
    p_value = 1.0 if b + c == 0 else float(binomtest(b, b + c, 0.5).pvalue)
    return {"a_right_b_wrong": b, "a_wrong_b_right": c, "p_value": round(p_value, 6), "significant_at_0_05": p_value < 0.05}
