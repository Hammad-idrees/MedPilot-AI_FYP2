"""Train K ensemble members.  Usage: python -m neural_diagnosis.train --k 3 --epochs 8"""
from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F

from .data import age_bin, load_ddxplus, make_splits
from .model import DiagnosisNet, build_tokens, device_setup, sample_mask, severity_weights

CKPT = Path(__file__).resolve().parent / "checkpoints"
GAMMA, LAMBDA, BETA = 1.0, 0.02, 0.002


def to_device(data: dict, dev) -> dict:
    return {
        "X": torch.as_tensor(data["X"], device=dev),
        "init": torch.as_tensor(data["init"], device=dev),
        "age": torch.as_tensor(age_bin(data["age"]), device=dev),
        "sex": torch.as_tensor(data["sex"], device=dev),
        "y": torch.as_tensor(data["y"], device=dev),
    }


def new_net(data: dict, dev) -> DiagnosisNet:
    return DiagnosisNet(len(data["features"]), data["n_groups"], torch.as_tensor(data["groups"]),
                        n_diseases=len(data["diseases"])).to(dev)


def train_one(seed: int, data: dict, T: dict, splits: dict, epochs: int, dev, bs: int = 256,
              lr: float = 2e-3, log=print):
    torch.manual_seed(seed)
    np.random.seed(seed)
    net = new_net(data, dev)
    w = severity_weights(data["severity"], GAMMA, dev)
    tr = torch.as_tensor(splits["train"], device=dev)
    va = torch.as_tensor(splits["val"], device=dev)
    steps = epochs * (len(tr) // bs)
    opt = torch.optim.AdamW(net.parameters(), lr=lr, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=lr, total_steps=steps)
    gv = torch.Generator(device=dev).manual_seed(999)
    Sv = sample_mask(T["X"][va], T["init"][va], gv)
    hist, t0 = [], time.time()
    for ep in range(epochs):
        net.train()
        perm = tr[torch.randperm(len(tr), device=dev)]
        tot = 0.0
        for i in range(len(tr) // bs):
            b = perm[i * bs:(i + 1) * bs]
            X, y = T["X"][b], T["y"][b]
            S = sample_mask(X, T["init"][b])
            tok, val, valid = build_tokens(S, X.long())
            logits, dec, mu, logvar = net(tok, val, valid, T["age"][b], T["sex"][b], sample=True)
            ce = (w[y] * F.cross_entropy(logits, y, reduction="none")).mean()
            bce = (F.binary_cross_entropy_with_logits(dec, X.float(), reduction="none") * (~S)).sum(1).mean()
            kl = (-0.5 * (1 + logvar - mu.pow(2) - logvar.exp()).sum(1)).mean()
            loss = ce + LAMBDA * bce + BETA * kl
            opt.zero_grad(set_to_none=True)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(net.parameters(), 5.0)
            opt.step()
            sched.step()
            tot += loss.item()
        net.eval()
        with torch.inference_mode():
            lgs = []
            for j in range(0, len(va), 2048):
                sl = slice(j, j + 2048)
                tok, val, valid = build_tokens(Sv[sl], T["X"][va][sl].long())
                lgs.append(net(tok, val, valid, T["age"][va][sl], T["sex"][va][sl])[0])
            lg = torch.cat(lgs)
            vnll = F.cross_entropy(lg, T["y"][va]).item()
            vacc = (lg.argmax(1) == T["y"][va]).float().mean().item()
        hist.append({"epoch": ep + 1, "train_loss": tot / (len(tr) // bs), "val_nll_masked": vnll,
                     "val_top1_masked": vacc, "elapsed_s": time.time() - t0})
        log(f"seed {seed} ep {ep + 1}/{epochs} loss {hist[-1]['train_loss']:.4f} val_nll {vnll:.4f} "
            f"val_top1 {vacc:.4f} t {time.time() - t0:.0f}s")
    return net, time.time() - t0, hist


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--k", type=int, default=3)
    ap.add_argument("--epochs", type=int, default=8)
    ap.add_argument("--out", default=str(CKPT))
    ap.add_argument("--split-seed", type=int, default=0)
    ap.add_argument("--seed-base", type=int, default=1000)
    a = ap.parse_args()
    dev = device_setup()
    data = load_ddxplus()
    splits = make_splits(len(data["y"]), a.split_seed)
    T = to_device(data, dev)
    out = Path(a.out)
    out.mkdir(exist_ok=True, parents=True)
    meta = {"seeds": [], "seconds": [], "hist": [], "epochs": a.epochs, "device": str(dev),
            "gamma": GAMMA, "lambda": LAMBDA, "beta": BETA}
    for k in range(a.k):
        seed = a.seed_base + k
        net, secs, hist = train_one(seed, data, T, splits, a.epochs, dev)
        torch.save({"state": net.state_dict(), "cfg": net.cfg}, out / f"net{k}.pt")
        meta["seeds"].append(seed)
        meta["seconds"].append(secs)
        meta["hist"].append(hist)
        json.dump(meta, open(out / "meta.json", "w"), indent=1)
        print(f"net {k} done in {secs:.0f}s", flush=True)


if __name__ == "__main__":
    main()
