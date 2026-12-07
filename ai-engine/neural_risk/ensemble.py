"""Batched ensemble of the monotone multi-head additive network.

`StackedRiskNet` holds E independent networks as stacked parameters (leading dimension E) so that an ensemble, or the
refits of a Rao-Wu bootstrap, train in parallel on one GPU. Members never share parameters, data order or early stopping:
each member keeps its own best-validation snapshot, which is identical to training them one by one with early stopping.
The per-member architecture and the monotonicity rule are those of `model.MonotoneRiskNet` (same constraints, same
leakage mask). Averaging member probabilities preserves monotonicity, because every member has the same signs.
"""
from __future__ import annotations

import os
import time
from dataclasses import dataclass

import numpy as np
import torch
import torch.nn.functional as F
from torch import nn

WEIGHT_DECAY = 1e-4
BATCH = 1024
MAX_EPOCHS = int(os.environ.get("NR_MAX_EPOCHS", "1500"))  # the first full run used 400 and was truncated (see RUNLOG run 6)
PATIENCE = 40
EVAL_ROWS = 2048


def pick_device() -> str:
    return "cuda" if torch.cuda.is_available() else "cpu"


class StackedRiskNet(nn.Module):
    def __init__(self, allowed: np.ndarray, sign: np.ndarray, member_seeds: list[int], hidden: int = 16, embed: int = 8,
                 init_scale: float = 0.05) -> None:
        super().__init__()
        heads, feats = allowed.shape
        self.members = len(member_seeds)
        self.register_buffer("mono_feat", torch.tensor((sign != 0).any(axis=0), dtype=torch.bool))
        self.register_buffer("allowed", torch.tensor(allowed))
        self.register_buffer("sign", torch.tensor(sign))
        draws = []
        for seed in member_seeds:  # every member is initialised from its own generator, independent of how members are chunked
            g = torch.Generator().manual_seed(int(seed))
            draws.append((torch.randn(feats, hidden, generator=g) * 0.5, torch.randn(feats, hidden, generator=g) * 0.5,
                          torch.randn(feats, hidden, embed, generator=g) * init_scale,
                          torch.randn(heads, feats, embed, generator=g) * init_scale))
        self.w1 = nn.Parameter(torch.stack([d[0] for d in draws]))
        self.b1 = nn.Parameter(torch.stack([d[1] for d in draws]))
        self.w2 = nn.Parameter(torch.stack([d[2] for d in draws]))
        self.b2 = nn.Parameter(torch.zeros(self.members, feats, embed))
        self.u = nn.Parameter(torch.stack([d[3] for d in draws]))
        self.bias = nn.Parameter(torch.zeros(self.members, heads))

    def head_weights(self) -> torch.Tensor:
        pos = F.softplus(self.u)
        s = self.sign[None, :, :, None]
        weights = torch.where(s == 0, self.u, torch.where(s > 0, pos, -pos))
        return weights * self.allowed[None, :, :, None]

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        """x: [n, F] (shared) or [E, n, F] (per member). Returns logits [E, n, heads]."""
        if x.dim() == 2:
            x = x[None].expand(self.members, -1, -1)
        w1 = torch.where(self.mono_feat[None, :, None], F.softplus(self.w1), self.w1)
        w2 = torch.where(self.mono_feat[None, :, None, None], F.softplus(self.w2), self.w2)
        hidden = torch.tanh(x[..., None] * w1[:, None] + self.b1[:, None])  # [E, n, F, H]
        embedded = torch.einsum("enjh,ejhm->enjm", hidden, w2) + self.b2[:, None]
        return torch.einsum("enjm,ekjm->enk", embedded, self.head_weights()) + self.bias[:, None]

    def predict_logits(self, x: torch.Tensor) -> torch.Tensor:
        """Row-chunked forward pass (no grad) to bound memory: [E, n, heads]."""
        outs = []
        with torch.no_grad():
            for start in range(0, x.shape[-2], EVAL_ROWS):
                outs.append(self(x[..., start:start + EVAL_ROWS, :]))
        return torch.cat(outs, dim=1)


def _loss_per_member(logits: torch.Tensor, y: torch.Tensor, w: torch.Tensor) -> torch.Tensor:
    """logits [E,n,K]; y [n,K] or [E,n,K] with NaN for missing labels; w [E,n] or [n]. Weighted mean over rows, summed over heads."""
    observed = ~torch.isnan(y)
    y0 = torch.where(observed, y, torch.zeros_like(y))
    per = F.binary_cross_entropy_with_logits(logits, y0.expand_as(logits), reduction="none") * observed.expand_as(logits)
    w3 = (w if w.dim() == 2 else w[None])[..., None]
    return (per * w3).sum(dim=(1, 2)) / (w3.sum(dim=(1, 2)))


@dataclass
class FitResult:
    net: StackedRiskNet
    best_val_loss: np.ndarray  # [E]
    epochs: np.ndarray  # [E] epoch of best snapshot
    seconds: float
    config: dict


def fit_stacked(x: np.ndarray, y: np.ndarray, w: np.ndarray, vx: np.ndarray, vy: np.ndarray, vw: np.ndarray, *,
                allowed: np.ndarray, sign: np.ndarray, member_seeds: list[int], hidden: int = 16, init_scale: float = 0.3,
                lr: float = 1e-2, weight_decay: float = WEIGHT_DECAY, device: str | None = None,
                max_epochs: int = MAX_EPOCHS, patience: int = PATIENCE) -> FitResult:
    """Train len(member_seeds) networks in parallel. `w` is [n] (shared) or [E, n] (per-member training weights, e.g. Rao-Wu refits)."""
    device = device or pick_device()
    start = time.time()
    E = len(member_seeds)
    net = StackedRiskNet(allowed, sign, member_seeds, hidden=hidden, init_scale=init_scale).to(device)
    opt = torch.optim.Adam(net.parameters(), lr=lr, weight_decay=weight_decay)
    tx, ty = torch.as_tensor(x, dtype=torch.float32, device=device), torch.as_tensor(y, dtype=torch.float32, device=device)
    w2d = np.broadcast_to(w, (E, len(x))) if w.ndim == 1 else w
    tw = torch.as_tensor(np.ascontiguousarray(w2d / w2d.mean(axis=1, keepdims=True)), dtype=torch.float32, device=device)
    vxt, vyt = torch.as_tensor(vx, dtype=torch.float32, device=device), torch.as_tensor(vy, dtype=torch.float32, device=device)
    vwt = torch.as_tensor(vw / vw.mean(), dtype=torch.float32, device=device)
    rngs = [np.random.default_rng(int(s) + 12345) for s in member_seeds]
    n = len(x)
    best = torch.full((E,), float("inf"), device=device)
    best_epoch = torch.zeros(E, dtype=torch.long, device=device)
    stale = torch.zeros(E, dtype=torch.long, device=device)
    best_state = {k: v.detach().clone() for k, v in net.state_dict().items()}
    member_rows = torch.arange(E, device=device)[:, None]
    for epoch in range(max_epochs):
        net.train()
        order = torch.as_tensor(np.stack([r.permutation(n) for r in rngs]), device=device)  # [E, n]
        for s in range(0, n, BATCH):
            idx = order[:, s:s + BATCH]
            opt.zero_grad(set_to_none=True)
            logits = net(tx[idx])
            loss = _loss_per_member(logits, ty[idx], tw[member_rows, idx]).sum()
            loss.backward()
            opt.step()
        net.eval()
        val = _loss_per_member(net.predict_logits(vxt), vyt, vwt)
        improved = val < best - 1e-5
        best = torch.where(improved, val, best)
        best_epoch = torch.where(improved, torch.full_like(best_epoch, epoch), best_epoch)
        stale = torch.where(improved, torch.zeros_like(stale), stale + 1)
        if improved.any():
            for k, v in net.state_dict().items():
                if v.dim() > 0 and v.shape[0] == E and k not in ("mono_feat", "allowed", "sign"):
                    mask = improved.view(E, *([1] * (v.dim() - 1)))
                    best_state[k] = torch.where(mask, v.detach(), best_state[k])
        if bool((stale >= patience).all()):
            break
    net.load_state_dict(best_state)
    net.eval()
    return FitResult(net, best.cpu().numpy(), best_epoch.cpu().numpy(), time.time() - start,
                     {"hidden": hidden, "init_scale": init_scale, "lr": lr, "weight_decay": weight_decay, "members": E, "epochs_run": epoch + 1, "device": device})


def predict_members(net: StackedRiskNet, x: np.ndarray) -> np.ndarray:
    """Per-member probabilities [E, n, heads] as float64 numpy."""
    device = next(net.parameters()).device
    xt = torch.as_tensor(x, dtype=torch.float32, device=device)
    return torch.sigmoid(net.predict_logits(xt)).double().cpu().numpy()


def ensemble_mean(member_probs: np.ndarray) -> np.ndarray:
    """Mean of member probabilities [E, n, heads] -> [n, heads]."""
    return member_probs.mean(axis=0)


def fit_chunked(x, y, w, vx, vy, vw, *, member_seeds, chunk: int, **kwargs) -> tuple[list[StackedRiskNet], list[FitResult]]:
    """Fit many members in chunks of `chunk` (GPU memory). w is [n] or [E_total, n]."""
    nets, results = [], []
    for s in range(0, len(member_seeds), chunk):
        part = member_seeds[s:s + chunk]
        wp = w if w.ndim == 1 else w[s:s + chunk]
        result = fit_stacked(x, y, wp, vx, vy, vw, member_seeds=part, **kwargs)
        nets.append(result.net)
        results.append(result)
    return nets, results
