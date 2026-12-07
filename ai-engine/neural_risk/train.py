"""Train the neural model and the XGBoost / logistic baselines (same features, same leakage masks, survey-weighted)."""
from __future__ import annotations

import copy
import time

import numpy as np
import torch
import xgboost as xgb
from sklearn.linear_model import LogisticRegression

from .data import HEADS, Split, allowed_mask, sign_matrix
from .model import MonotoneRiskNet

MAX_EPOCHS = 400
PATIENCE = 40
BATCH = 1024
LR = 1e-2
WEIGHT_DECAY = 1e-4


def _weighted_bce(logits: torch.Tensor, y: torch.Tensor, w: torch.Tensor) -> torch.Tensor:
    observed = ~torch.isnan(y)
    y0 = torch.where(observed, y, torch.zeros_like(y))
    per = torch.nn.functional.binary_cross_entropy_with_logits(logits, y0, reduction="none")
    return (per * w[:, None] * observed).sum() / w.sum()


def train_neural(train: Split, val: Split, seed: int = 0, device: str = "cpu", init_scale: float = 0.05, lr: float = LR) -> tuple[MonotoneRiskNet, dict]:
    torch.manual_seed(seed)
    torch.set_num_threads(4)
    net = MonotoneRiskNet(allowed_mask(), sign_matrix(), init_scale=init_scale).to(device)
    opt = torch.optim.Adam(net.parameters(), lr=lr, weight_decay=WEIGHT_DECAY)
    scale = train.w.mean()
    tx, ty = (torch.tensor(a, device=device) for a in (train.x, train.y))
    tw = torch.tensor(train.w / scale, dtype=torch.float32, device=device)
    vx, vy = (torch.tensor(a, device=device) for a in (val.x, val.y))
    vw = torch.tensor(val.w / scale, dtype=torch.float32, device=device)
    rng = np.random.default_rng(seed)
    best, best_state, stale, history = float("inf"), None, 0, []
    for epoch in range(MAX_EPOCHS):
        net.train()
        order = rng.permutation(len(tx))
        for start in range(0, len(order), BATCH):
            idx = torch.tensor(order[start:start + BATCH], device=device)
            opt.zero_grad()
            loss = _weighted_bce(net(tx[idx]), ty[idx], tw[idx]) * (tw.sum() / tw[idx].sum())
            loss.backward()
            opt.step()
        net.eval()
        with torch.no_grad():
            val_loss = float(_weighted_bce(net(vx), vy, vw))
        history.append(val_loss)
        if val_loss < best - 1e-5:
            best, best_state, stale = val_loss, copy.deepcopy(net.state_dict()), 0
        else:
            stale += 1
            if stale >= PATIENCE:
                break
    net.load_state_dict(best_state)
    return net, {"epochs_run": len(history), "best_val_loss": best, "device": device, "init_scale": init_scale, "lr": lr}


def predict_neural(net: MonotoneRiskNet, x: np.ndarray, device: str = "cpu") -> np.ndarray:
    net.eval()
    with torch.no_grad():
        return torch.sigmoid(net(torch.tensor(x, device=device))).cpu().numpy()


def _columns(k: int) -> np.ndarray:
    return np.flatnonzero(allowed_mask()[k] > 0)


def train_baselines(train: Split, val: Split, test: Split) -> dict[str, dict[str, np.ndarray]]:
    """Per-head XGBoost and logistic regression on that head's allowed columns; returns probabilities for val and test."""
    out: dict[str, dict[str, np.ndarray]] = {"xgboost": {}, "logistic": {}}
    for k, head in enumerate(HEADS):
        cols = _columns(k)
        keep = ~np.isnan(train.y[:, k])
        vkeep = ~np.isnan(val.y[:, k])
        x, y, w = train.x[keep][:, cols], train.y[keep, k], train.w[keep] / train.w[keep].mean()
        boost = xgb.XGBClassifier(
            n_estimators=400, max_depth=3, learning_rate=0.05, subsample=0.8, colsample_bytree=0.8,
            eval_metric="logloss", early_stopping_rounds=30, n_jobs=4, random_state=0,
        )
        boost.fit(x, y, sample_weight=w, eval_set=[(val.x[vkeep][:, cols], val.y[vkeep, k])],
                  sample_weight_eval_set=[val.w[vkeep] / val.w[vkeep].mean()], verbose=False)
        logit = LogisticRegression(C=1.0, max_iter=2000)
        logit.fit(x, y, sample_weight=w)
        out["xgboost"][head] = {"val": boost.predict_proba(val.x[:, cols])[:, 1], "test": boost.predict_proba(test.x[:, cols])[:, 1]}
        out["logistic"][head] = {"val": logit.predict_proba(val.x[:, cols])[:, 1], "test": logit.predict_proba(test.x[:, cols])[:, 1]}
    return out


def timed(fn, *args, **kwargs):
    start = time.time()
    result = fn(*args, **kwargs)
    return result, time.time() - start
