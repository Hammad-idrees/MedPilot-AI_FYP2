"""Multi-head monotone additive network: logit_k = b_k + sum_j M_kj u_kj^T f_j(x_j)."""
from __future__ import annotations

import numpy as np
import torch
import torch.nn.functional as F
from torch import nn


class MonotoneRiskNet(nn.Module):
    def __init__(self, allowed: np.ndarray, sign: np.ndarray, hidden: int = 16, embed: int = 8, init_scale: float = 0.05) -> None:
        super().__init__()
        heads, feats = allowed.shape
        # A shared f_j is monotone increasing if ANY head constrains j (non-negative weights, increasing tanh).
        self.register_buffer("mono_feat", torch.tensor((sign != 0).any(axis=0), dtype=torch.bool))
        self.register_buffer("allowed", torch.tensor(allowed))
        self.register_buffer("sign", torch.tensor(sign))
        self.w1 = nn.Parameter(torch.randn(feats, hidden) * 0.5)
        self.b1 = nn.Parameter(torch.randn(feats, hidden) * 0.5)
        self.w2 = nn.Parameter(torch.randn(feats, hidden, embed) * init_scale)
        self.b2 = nn.Parameter(torch.zeros(feats, embed))
        self.u = nn.Parameter(torch.randn(heads, feats, embed) * init_scale)
        self.bias = nn.Parameter(torch.zeros(heads))

    def _pos(self, raw: torch.Tensor, flag: torch.Tensor) -> torch.Tensor:
        return torch.where(flag, F.softplus(raw), raw)

    def encode(self, x: torch.Tensor) -> torch.Tensor:
        flag1 = self.mono_feat[:, None]
        w1 = self._pos(self.w1, flag1)
        w2 = self._pos(self.w2, self.mono_feat[:, None, None])
        hidden = torch.tanh(x[:, :, None] * w1 + self.b1)
        return torch.einsum("njh,jhm->njm", hidden, w2) + self.b2

    def head_weights(self) -> torch.Tensor:
        pos = F.softplus(self.u)
        s = self.sign[:, :, None]
        constrained = torch.where(s > 0, pos, -pos)
        weights = torch.where(s == 0, self.u, constrained)
        return weights * self.allowed[:, :, None]

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return torch.einsum("njm,kjm->nk", self.encode(x), self.head_weights()) + self.bias
