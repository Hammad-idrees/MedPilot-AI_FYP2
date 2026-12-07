"""Baselines on the same partial answers: XGBoost and Gaussian/Bernoulli naive Bayes.

Partial state = shown mask S plus values V.  XGBoost sees NaN for unshown features;
naive Bayes marginalises them out (only shown features contribute)."""
from __future__ import annotations

import numpy as np
import torch


class NaiveBayes:
    """Bernoulli on evidences and sex, Gaussian on age, Laplace smoothing alpha=1."""

    def fit(self, X: np.ndarray, age: np.ndarray, sex: np.ndarray, y: np.ndarray, n_cls: int):
        Xf = X.astype(np.float64)
        self.logprior = np.log(np.bincount(y, minlength=n_cls) + 1.0)
        self.logprior -= np.log(np.exp(self.logprior).sum())
        th = np.stack([(Xf[y == c].sum(0) + 1) / ((y == c).sum() + 2) for c in range(n_cls)])
        self.l1, self.l0 = np.log(th), np.log1p(-th)
        self.mu = np.array([age[y == c].mean() for c in range(n_cls)])
        self.sd = np.array([age[y == c].std() + 1.0 for c in range(n_cls)])
        sx = np.array([(sex[y == c].sum() + 1) / ((y == c).sum() + 2) for c in range(n_cls)])
        self.lsex1, self.lsex0 = np.log(sx), np.log1p(-sx)
        return self

    def predict_proba(self, S: np.ndarray, V: np.ndarray, age: np.ndarray, sex: np.ndarray) -> np.ndarray:
        pos = (S & V).astype(np.float64)
        neg = (S & ~V).astype(np.float64)
        lp = self.logprior[None] + pos @ self.l1.T + neg @ self.l0.T
        lp += -0.5 * ((age[:, None] - self.mu[None]) / self.sd[None]) ** 2 - np.log(self.sd)[None]
        lp += np.where(sex[:, None] == 1, self.lsex1[None], self.lsex0[None])
        lp -= lp.max(1, keepdims=True)
        p = np.exp(lp)
        return p / p.sum(1, keepdims=True)


def partial_features(S: np.ndarray, V: np.ndarray, age: np.ndarray, sex: np.ndarray) -> np.ndarray:
    Xn = np.where(S, V.astype(np.float32), np.nan).astype(np.float32)
    return np.concatenate([age[:, None].astype(np.float32), sex[:, None].astype(np.float32), Xn], axis=1)


def positives_only_mask(X: torch.Tensor, init: torch.Tensor, n_show, gen: torch.Generator) -> torch.Tensor:
    """Initial complaint + random present answers up to n_show in total; n_show=None -> all present answers."""
    if n_show is None:
        return X.clone()
    keys = torch.rand(X.shape, device=X.device, generator=gen).masked_fill(~X, 9.0)
    keys[torch.arange(X.shape[0], device=X.device), init] = -1.0
    rank = keys.argsort(1).argsort(1)
    return (rank < n_show) & X


def train_xgboost(X: np.ndarray, init: np.ndarray, age: np.ndarray, sex: np.ndarray, y: np.ndarray,
                  n_cls: int, copies: int = 2, seed: int = 0, rounds: int = 120, device: str = "cuda"):
    """Train on `copies` random positives-only masks of every training patient (3/10/all mixture)."""
    import xgboost as xgb
    rng = np.random.default_rng(seed)
    feats, labels = [], []
    Xt = torch.as_tensor(X)
    it = torch.as_tensor(init)
    g = torch.Generator().manual_seed(seed)
    for _ in range(copies):
        ns = rng.choice([3, 10, 20, None], size=len(X))
        S = np.zeros_like(X)
        for n in (3, 10, 20, None):
            m = np.array([v == n for v in ns]) if n is not None else np.array([v is None for v in ns])
            if m.any():
                S[m] = positives_only_mask(Xt[m], it[m], n, g).numpy()
        feats.append(partial_features(S, X, age, sex))
        labels.append(y)
    F_, y_ = np.concatenate(feats), np.concatenate(labels)
    clf = xgb.XGBClassifier(n_estimators=rounds, max_depth=6, learning_rate=0.2, subsample=0.8,
                            colsample_bytree=0.6, tree_method="hist", device=device, n_jobs=4,
                            objective="multi:softprob", num_class=n_cls, random_state=seed)
    clf.fit(F_, y_)
    return clf
