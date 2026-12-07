"""DDXPlus loading for all 49 diseases.

Every distinct evidence string (e.g. ``E_91`` or ``E_54_@_V_161``) is one binary
feature.  A feature's *group* is its base question code (``E_54``).  Recorded
evidences are the present (value 1) answers; everything else is 0 when asked.
"""
from __future__ import annotations

import ast
import json
import zipfile
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent
RAW = ROOT.parent / "data" / "raw" / "ddxplus"
CACHE = ROOT / ".cache" / "ddxplus_all49.npz"
N_AGE_BINS = 22


def age_bin(age: np.ndarray) -> np.ndarray:
    return np.clip(np.asarray(age) // 5, 0, N_AGE_BINS - 1).astype(np.int64)


def load_conditions() -> tuple[list[str], np.ndarray]:
    """English disease names and severity levels, in file order."""
    cond = json.load(open(RAW / "release_conditions.json", encoding="utf-8"))
    names = [v["cond-name-eng"] for v in cond.values()]
    sev = np.array([v["severity"] for v in cond.values()], dtype=np.int64)
    return names, sev


def load_ddxplus(use_cache: bool = True) -> dict:
    names, sev = load_conditions()
    if use_cache and CACHE.exists():
        z = np.load(CACHE, allow_pickle=True)
        return {
            "X": z["X"], "init": z["init"], "age": z["age"], "sex": z["sex"], "y": z["y"],
            "features": list(z["features"]), "groups": z["groups"], "n_groups": int(z["n_groups"]),
            "diseases": names, "severity": sev,
        }
    zf = zipfile.ZipFile(RAW / "release_test_patients.zip")
    df = pd.read_csv(zf.open(zf.namelist()[0]))
    ev = df["EVIDENCES"].map(ast.literal_eval)
    features = sorted({e for lst in ev for e in lst})
    fidx = {f: i for i, f in enumerate(features)}
    base = [f.split("_@_")[0] for f in features]
    gnames = sorted(set(base))
    groups = np.array([gnames.index(b) for b in base], dtype=np.int64)
    X = np.zeros((len(df), len(features)), dtype=bool)
    for r, lst in enumerate(ev):
        X[r, [fidx[e] for e in lst]] = True
    dis_idx = {n: i for i, n in enumerate(names)}
    missing = set(df["PATHOLOGY"]) - set(dis_idx)
    if missing:
        raise ValueError(f"PATHOLOGY names not in conditions file: {missing}")
    y = df["PATHOLOGY"].map(dis_idx).to_numpy(np.int64)
    init = df["INITIAL_EVIDENCE"].map(fidx).to_numpy(np.int64)
    age = df["AGE"].to_numpy(np.int64)
    sex = (df["SEX"] == "M").to_numpy(np.int64)
    CACHE.parent.mkdir(exist_ok=True)
    np.savez_compressed(CACHE, X=X, init=init, age=age, sex=sex, y=y, features=np.array(features),
                        groups=groups, n_groups=len(gnames))
    return {"X": X, "init": init, "age": age, "sex": sex, "y": y, "features": features,
            "groups": groups, "n_groups": len(gnames), "diseases": names, "severity": sev}


def make_splits(n: int, seed: int = 0, fracs=(0.70, 0.10, 0.10, 0.10)) -> dict[str, np.ndarray]:
    """Patient-level random split into train / val / cal / test."""
    perm = np.random.default_rng(seed).permutation(n)
    cuts = np.cumsum([int(round(f * n)) for f in fracs])[:-1]
    parts = np.split(perm, cuts)
    return dict(zip(("train", "val", "cal", "test"), parts))


def stratified_subsample(y: np.ndarray, idx: np.ndarray, cap: int, seed: int) -> np.ndarray:
    """At most ``cap`` patients per disease from ``idx``."""
    rng = np.random.default_rng(seed)
    out = []
    for c in np.unique(y[idx]):
        members = idx[y[idx] == c]
        out.append(rng.permutation(members)[:cap])
    return np.sort(np.concatenate(out))
