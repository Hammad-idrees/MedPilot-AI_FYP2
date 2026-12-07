"""Produce checkpoints/serving.json for POST /predict/neural-diagnosis (evaluate.py does not save its calibration).

Usage (from ai-engine/): python -m neural_diagnosis.calibrate [--ckpt DIR] [--device cpu]
Same protocol as the greedy-EIG rows of evaluate.py (split seed 0): temperature refit on interview-visited states of a
natural-mix validation sample, then class-conditional conformal thresholds (alpha 0.10) from greedy interviews of a
class-stratified calibration sample. Also stores the vocabulary and question texts so serving needs no raw data.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import math
from pathlib import Path

import numpy as np
import torch

from .conformal import fit_thresholds
from .data import RAW, age_bin, load_ddxplus, make_splits, stratified_subsample
from .evaluate import ALPHA, QMAX, TAU
from .interview import run_interview
from .model import Ensemble, fit_temperature, sample_mask
from .serving_io import CKPT, load_nets


def evidence_texts(features: list[str]) -> dict[str, dict]:
    ev = json.load(open(RAW / "release_evidences.json", encoding="utf-8"))
    out = {}
    for f in features:
        base, _, val = f.partition("_@_")
        e = ev.get(base, {})
        meaning = e.get("value_meaning", {}).get(val, {}).get("en") if val else None
        out[f] = {"question": e.get("question_en"), "value": meaning, "antecedent": bool(e.get("is_antecedent"))}
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--ckpt", default=str(CKPT))
    ap.add_argument("--device", default="cpu")
    ap.add_argument("--cal-cap", type=int, default=150)
    a = ap.parse_args()
    torch.set_num_threads(4)
    dev = torch.device(a.device)
    ckpt = Path(a.ckpt)
    data = load_ddxplus()
    names, sev = data["diseases"], data["severity"]
    y_all = data["y"]
    sp = make_splits(len(y_all), 0)
    ens = Ensemble(load_nets(ckpt, a.device))

    def tens(idx):
        i = np.asarray(idx)
        return (torch.as_tensor(data["X"][i], device=dev), torch.as_tensor(data["init"][i], device=dev),
                torch.as_tensor(age_bin(data["age"][i]), device=dev), torch.as_tensor(data["sex"][i], device=dev),
                torch.as_tensor(y_all[i], device=dev))

    Xv, iv, av, sv, yv = tens(sp["val"])
    Sv = sample_mask(Xv, iv, torch.Generator(device=dev).manual_seed(7))
    ens.T = fit_temperature(ens.per_model_probs(Sv, Xv.long(), av, sv), yv)
    val_nat = np.random.default_rng(3).choice(sp["val"], size=min(3000, len(sp["val"])), replace=False)
    cal_pool = np.concatenate([sp["cal"], np.setdiff1d(sp["val"], val_nat)])
    cal_idx = stratified_subsample(y_all, cal_pool, a.cal_cap, 21)
    Xn, in_, an_, sn_, yn_ = tens(val_nat)
    _, _, Sf, Vf = run_interview(ens, Xn, in_, an_, sn_, "greedy_eig", TAU, QMAX, seed=4, return_states=True)
    temp = fit_temperature(ens.per_model_probs(Sf, Vf, an_, sn_), yn_)
    ens.T = temp
    print("temperature", temp, flush=True)
    Xc, ic, ac, sc_, yc = tens(cal_idx)
    pc, _ = run_interview(ens, Xc, ic, ac, sc_, "greedy_eig", TAU, QMAX, seed=1)
    thr, rare = fit_thresholds(pc.cpu().numpy(), yc.cpu().numpy(), ALPHA)
    serving = {
        "features": data["features"], "groups": [int(g) for g in data["groups"]], "n_groups": data["n_groups"],
        "diseases": names, "severity": [int(s) for s in sev], "temperature": temp,
        "alpha": ALPHA, "tau": TAU, "q_max": QMAX,
        "thresholds": [None if math.isinf(float(t)) else float(t) for t in thr],  # null = always listed
        "always_listed": [names[c] for c in rare],
        "n_calibration_patients": int(len(cal_idx)), "calibration": "greedy-EIG interview states, split seed 0, class-stratified cap %d" % a.cal_cap,
        "evidence": evidence_texts(data["features"]), "date": dt.date.today().isoformat(),
    }
    (ckpt / "serving.json").write_text(json.dumps(serving), encoding="utf-8")
    print("wrote", ckpt / "serving.json", "always listed:", serving["always_listed"], flush=True)


if __name__ == "__main__":
    main()
