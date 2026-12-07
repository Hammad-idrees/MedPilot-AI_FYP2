"""Adaptive interview: greedy expected information gain vs random questions.
The stopping rule uses only the ensemble posterior (>= tau) -- never conformal thresholds."""
from __future__ import annotations

import torch

from .model import Ensemble, build_tokens, entropy


@torch.inference_mode()
def greedy_pick(ens: Ensemble, S, V, age, sex, n_cand: int = 48, max_seqs: int = 8192) -> torch.Tensor:
    """EIG (member 0 for speed) over the n_cand unasked questions whose decoder answer is most uncertain."""
    net, T = ens.nets[0], ens.T
    net.eval()
    A = S.shape[0]
    out = torch.empty(A, dtype=torch.long, device=S.device)
    step = max(1, max_seqs // (n_cand * 2))
    for i in range(0, A, step):
        s, v, ab, sx = S[i:i + step], V[i:i + step], age[i:i + step], sex[i:i + step]
        a = s.shape[0]
        tok, val, valid = build_tokens(s, v)
        L = tok.shape[1]
        logits, dec, _, _ = net(tok, val, valid, ab, sx)
        h0 = entropy(torch.softmax(logits / T, -1))
        d = torch.sigmoid(dec)
        score = (d * (1 - d)).masked_fill(s, -1.0)
        cand = score.topk(n_cand, dim=1).indices                       # (a,C)
        tok2 = torch.cat([tok[:, None, None, :].expand(a, n_cand, 2, L),
                          cand[:, :, None, None].expand(a, n_cand, 2, 1)], dim=-1).reshape(-1, L + 1)
        ans = torch.tensor([0, 1], device=S.device)[None, None, :].expand(a, n_cand, 2)
        val2 = torch.cat([val[:, None, None, :].expand(a, n_cand, 2, L), ans[..., None]], dim=-1).reshape(-1, L + 1)
        valid2 = torch.cat([valid[:, None, None, :].expand(a, n_cand, 2, L),
                            torch.ones(a, n_cand, 2, 1, dtype=torch.bool, device=S.device)], dim=-1).reshape(-1, L + 1)
        ab2 = ab[:, None, None].expand(a, n_cand, 2).reshape(-1)
        sx2 = sx[:, None, None].expand(a, n_cand, 2).reshape(-1)
        lg2, _, _, _ = net(tok2, val2, valid2, ab2, sx2)
        h1 = entropy(torch.softmax(lg2 / T, -1)).reshape(a, n_cand, 2)
        pa1 = torch.gather(d, 1, cand)
        eig = h0[:, None] - (pa1 * h1[..., 1] + (1 - pa1) * h1[..., 0])
        out[i:i + a] = torch.gather(cand, 1, eig.argmax(1, keepdim=True)).squeeze(1)
    return out


@torch.inference_mode()
def run_interview(ens: Ensemble, X, init, age, sex, policy: str, tau: float = 0.90, q_max: int = 30,
                  seed: int = 0, n_cand: int = 48, return_states: bool = False):
    """Returns final ensemble probabilities (P,49) and number of questions asked (P,)."""
    P, Fn = X.shape
    dev = X.device
    gen = torch.Generator(device=dev).manual_seed(seed)
    S = torch.zeros(P, Fn, dtype=torch.bool, device=dev)
    V = torch.zeros(P, Fn, dtype=torch.long, device=dev)
    ar = torch.arange(P, device=dev)
    S[ar, init] = True
    V[ar, init] = 1
    asked = torch.zeros(P, dtype=torch.long, device=dev)
    active = torch.ones(P, dtype=torch.bool, device=dev)
    for _ in range(q_max):
        idx = active.nonzero().squeeze(1)
        if len(idx) == 0:
            break
        p, _ = ens.probs(S[idx], V[idx], age[idx], sex[idx])
        done = p.max(1).values >= tau
        active[idx[done]] = False
        idx = idx[~done]
        if len(idx) == 0:
            break
        if policy == "greedy_eig":
            q = greedy_pick(ens, S[idx], V[idx], age[idx], sex[idx], n_cand)
        elif policy == "random":
            r = torch.rand(len(idx), Fn, device=dev, generator=gen).masked_fill(S[idx], -1.0)
            q = r.argmax(1)
        else:
            raise ValueError(policy)
        S[idx, q] = True
        V[idx, q] = X[idx, q].long()
        asked[idx] += 1
    p, _ = ens.probs(S, V, age, sex)
    return (p, asked, S, V) if return_states else (p, asked)
