"""Set-transformer style partial-VAE diagnosis network and ensemble helpers."""
from __future__ import annotations

import math

import torch
import torch.nn as nn
import torch.nn.functional as F

from .data import N_AGE_BINS


def device_setup(threads: int = 4, gpu_gb: float = 2.5) -> torch.device:
    torch.set_num_threads(threads)
    if torch.cuda.is_available():
        total = torch.cuda.get_device_properties(0).total_memory / 2**30
        torch.cuda.set_per_process_memory_fraction(min(1.0, gpu_gb / total))
        return torch.device("cuda")
    return torch.device("cpu")


def build_tokens(S: torch.Tensor, V: torch.Tensor):
    """Dense shown-mask S (B,F) bool and values V (B,F) long -> compact padded tokens."""
    counts = S.sum(1)
    L = int(counts.max().item()) if S.shape[0] else 1
    L = max(L, 1)
    order = torch.argsort(S.to(torch.int8), dim=1, descending=True, stable=True)[:, :L]
    valid = torch.gather(S, 1, order)
    val = torch.gather(V, 1, order)
    return order, val, valid


def sample_mask(X: torch.Tensor, init: torch.Tensor, gen: torch.Generator | None = None, max_neg: int = 40):
    """Random answer masking: hide a random fraction of the present answers (initial complaint always
    shown), occasionally show everything, and show a few random absent answers.  Returns S (shown)."""
    B, Fn = X.shape
    dev = X.device
    u = torch.rand(B, 1, device=dev, generator=gen) ** 2
    full = torch.rand(B, 1, device=dev, generator=gen) < 0.2
    r = torch.where(full, torch.ones_like(u), u)
    S = X & (torch.rand(B, Fn, device=dev, generator=gen) < r)
    S[torch.arange(B, device=dev), init] = True
    m = torch.randint(0, max_neg + 1, (B, 1), device=dev, generator=gen).float()
    m = torch.where(torch.rand(B, 1, device=dev, generator=gen) < 0.5, torch.zeros_like(m), m)
    S = S | (~X & (torch.rand(B, Fn, device=dev, generator=gen) < m / Fn))
    return S


class DiagnosisNet(nn.Module):
    def __init__(self, n_features: int, n_groups: int, feat_group: torch.Tensor, n_diseases: int = 49,
                 d: int = 64, heads: int = 4, layers: int = 2, latent: int = 32, ff: int = 128, dropout: float = 0.1):
        super().__init__()
        self.cfg = dict(n_features=n_features, n_groups=n_groups, n_diseases=n_diseases, d=d, heads=heads,
                        layers=layers, latent=latent, ff=ff, dropout=dropout)
        self.register_buffer("feat_group", feat_group.long())
        self.fe = nn.Embedding(n_features, d)
        self.ge = nn.Embedding(n_groups, d)
        self.ve = nn.Embedding(2, d)
        self.agee = nn.Embedding(N_AGE_BINS, d)
        self.sexe = nn.Embedding(2, d)
        block = nn.TransformerEncoderLayer(d, heads, ff, dropout, batch_first=True, norm_first=True)
        self.enc = nn.TransformerEncoder(block, layers, enable_nested_tensor=False)
        self.pool_score = nn.Linear(d, 1)
        self.to_latent = nn.Linear(2 * d, 2 * latent)
        self.disease_head = nn.Sequential(nn.Linear(latent, 128), nn.GELU(), nn.Linear(128, n_diseases))
        self.decoder = nn.Sequential(nn.Linear(latent, 256), nn.GELU(), nn.Linear(256, n_features))
        self.latent = latent

    def encode(self, tok, val, valid, age_bin, sex):
        x = self.fe(tok) + self.ge(self.feat_group[tok]) + self.ve(val)
        special = torch.stack([self.agee(age_bin), self.sexe(sex)], dim=1)
        x = torch.cat([special, x], dim=1)
        mask = torch.cat([torch.ones(tok.shape[0], 2, dtype=torch.bool, device=tok.device), valid], dim=1)
        h = self.enc(x, src_key_padding_mask=~mask)
        att = self.pool_score(h).squeeze(-1).masked_fill(~mask, float("-inf")).softmax(-1)
        pooled = (att.unsqueeze(-1) * h).sum(1)
        mean = (h * mask.unsqueeze(-1)).sum(1) / mask.sum(1, keepdim=True)
        mu, logvar = self.to_latent(torch.cat([pooled, mean], dim=-1)).chunk(2, dim=-1)
        return mu, logvar.clamp(-8.0, 4.0)

    def forward(self, tok, val, valid, age_bin, sex, sample: bool = False):
        mu, logvar = self.encode(tok, val, valid, age_bin, sex)
        z = mu + torch.randn_like(mu) * torch.exp(0.5 * logvar) if sample else mu
        return self.disease_head(z), self.decoder(z), mu, logvar


def severity_weights(severity, gamma: float, device) -> torch.Tensor:
    """w_d = 1 + gamma * (5 - s_d) / 4 ; level 1 is the most severe (checked in RUNLOG)."""
    s = torch.as_tensor(severity, dtype=torch.float32, device=device)
    return 1.0 + gamma * (5.0 - s) / 4.0


class Ensemble:
    def __init__(self, nets: list[DiagnosisNet], temperature: float = 1.0):
        self.nets = nets
        self.T = float(temperature)

    @torch.inference_mode()
    def per_model_probs(self, S, V, age_bin, sex, bs: int = 4096) -> torch.Tensor:
        """(K,B,49) temperature-scaled softmax."""
        outs = []
        for net in self.nets:
            net.eval()
            chunks = []
            for i in range(0, S.shape[0], bs):
                tok, val, valid = build_tokens(S[i:i + bs], V[i:i + bs])
                logits, _, _, _ = net(tok, val, valid, age_bin[i:i + bs], sex[i:i + bs])
                chunks.append(logits)
            outs.append(torch.cat(chunks))
        return torch.stack(outs)

    def logits(self, *a, **k) -> torch.Tensor:
        return self.per_model_probs(*a, **k)

    def probs(self, S, V, age_bin, sex, bs: int = 4096):
        """Ensemble probabilities (B,49) and disagreement u (mean over diseases of std across members)."""
        lg = self.per_model_probs(S, V, age_bin, sex, bs)
        p = torch.softmax(lg / self.T, dim=-1)
        u = p.std(dim=0, unbiased=False).mean(-1) if p.shape[0] > 1 else torch.zeros(p.shape[1], device=p.device)
        return p.mean(0), u


def entropy(p: torch.Tensor) -> torch.Tensor:
    return -(p * torch.log(p.clamp_min(1e-12))).sum(-1)


def fit_temperature(logits_k: torch.Tensor, y: torch.Tensor) -> float:
    """Grid-search the single temperature minimising NLL of the ensemble-mean probability."""
    best, best_t = math.inf, 1.0
    for t in torch.linspace(0.4, 4.0, 73).tolist():
        p = torch.softmax(logits_k / t, dim=-1).mean(0)
        nll = F.nll_loss(torch.log(p.clamp_min(1e-12)), y).item()
        if nll < best:
            best, best_t = nll, t
    return best_t
