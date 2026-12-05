"""Phase 4: fits the symptom table and measures questioning on simulated patients.

Simulation: a patient starts by telling START_SYMPTOMS of their symptoms (chosen at random from their record); the
system then asks up to MAX_QUESTIONS questions and the simulated patient answers from the full record (yes if the
symptom is in it, else no). After every question we record top-1/top-3 accuracy, the conformal set's coverage and size.
Policies compared: information gain, random questions, and no questions.

Limits: a Kaggle sentence that does not mention a symptom does not prove it is absent, so some "no" answers are
assumptions; real patients also answer less reliably than a record.

The absent-findings strength is chosen on validation cases; the test cases are simulated once with the chosen one.
"""
from __future__ import annotations

import json
import time
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

from .. import conformal
from ..data.build import OUT_DIR as DATA_DIR
from ..data.ddxplus import _expand
from ..data.diseases import DISEASE_IDS
from ..data.vocabulary import SYMPTOM_IDS
from ..questioning import MAX_QUESTIONS, MIN_GAIN, NOT_ASKED, AbsentFindings, SymptomTable, expected_gains, learn_frequencies
from .core import to_matrix
from .ensemble import EnsembleModel
from .train_core import MODEL_DIR, REAL, load
from .train_phase3 import load_sets

START_SYMPTOMS = 2
DDX_SAMPLE = {"validate": 600, "test": 1500}
STRENGTHS = [0.0, 0.5, 1.0]
POLICIES = ["info_gain", "random", "none"]
KNOWLEDGE_WEIGHTS = [0.0, 0.2, 0.4, 0.6]


def _combine(probas: dict[str, np.ndarray], weights: dict[str, float]) -> np.ndarray:
    total = sum(weights.get(n, 0.0) for n in probas)
    p = sum(weights.get(n, 0.0) * q for n, q in probas.items()) / total
    return p / p.sum(axis=1, keepdims=True)


def _with_knowledge(base: dict[str, float], k: float) -> dict[str, float]:
    """The ensemble weights with the knowledge model at k and the others scaled to share the rest."""
    others = {m: w for m, w in base.items() if m != "knowledge"}
    total = sum(others.values()) or 1.0
    return {**{m: (1 - k) * w / total for m, w in others.items()}, "knowledge": k}


def _cases(frame: pd.DataFrame, n_ddx: int, rng: np.random.Generator) -> dict[str, pd.DataFrame]:
    real = frame[frame["source"].isin(REAL)]
    ddx = frame[frame["source"] == "ddx"]
    ddx = ddx.iloc[rng.permutation(len(ddx))[:n_ddx]]
    return {"real": real, "ddxplus": ddx}


def simulate(frame: pd.DataFrame, core, table: SymptomTable, sets, strength: float, policy: str,
             seed: int, base_weights: dict | None = None) -> dict:
    rng = np.random.default_rng(seed)
    absent_ev = AbsentFindings(table, strength)
    index = {d: i for i, d in enumerate(DISEASE_IDS)}
    records = [set(np.array(SYMPTOM_IDS)[row.astype(bool)]) for row in frame[SYMPTOM_IDS].to_numpy()]
    y = frame["label"].map(index).to_numpy()
    def opening(r: set[str]) -> set[str]:
        pool = sorted(r - {"fever"}) or sorted(r)  # "fever" is implied by high/low fever; draw the specific one
        return _expand(set(rng.choice(pool, size=min(START_SYMPTOMS, len(pool)), replace=False)))

    present = [opening(r) for r in records]
    absent: list[set[str]] = [set() for _ in records]
    stopped = np.zeros(len(records), bool)
    asked = np.zeros(len(records), int)
    steps = []
    for step in range(MAX_QUESTIONS + 1):
        if isinstance(core, EnsembleModel):
            # as in the app: the questioning weights only once the patient has answered something
            probas = core.member_probas(to_matrix(present), to_matrix(absent))
            answered_any = (asked > 0)[:, None]
            p = np.where(answered_any, core.combine(probas), _combine(probas, base_weights or core.weights))
        else:
            p = core.predict_proba(to_matrix(present))
        p = p * np.vstack([absent_ev.factor_vector(a) for a in absent])
        p /= p.sum(axis=1, keepdims=True)
        answer_sets = [set(conformal.sets(p[i:i + 1], sets.quantile_for(conformal.distinct(present[i])), sets.method)[0])
                       for i in range(len(present))]
        top3 = np.argsort(-p, axis=1)[:, :3]
        steps.append({"questions": step,
                      "top1": round(float((p.argmax(axis=1) == y).mean()), 4),
                      "top3": round(float((top3 == y[:, None]).any(axis=1).mean()), 4),
                      "set_coverage": round(float(np.mean([yi in s for s, yi in zip(answer_sets, y)])), 4),
                      "mean_set_size": round(float(np.mean([len(s) for s in answer_sets])), 3),
                      "single_disease_share": round(float(np.mean([len(s) == 1 for s in answer_sets])), 4),
                      "mean_questions_asked": round(float(asked.mean()), 3)})
        if step == MAX_QUESTIONS or policy == "none":
            if policy == "none":
                steps += [{**steps[-1], "questions": k} for k in range(1, MAX_QUESTIONS + 1)]
            break
        for i in range(len(records)):
            if stopped[i] or len(answer_sets[i]) == 1:
                stopped[i] = True
                continue
            known = present[i] | absent[i]
            if policy == "info_gain":
                gains = expected_gains(p[i], table.freq)
                options = [(g, s) for g, s in zip(gains, table.symptoms) if s not in known and s not in NOT_ASKED]
                g, target = max(options)
                if g < MIN_GAIN:
                    stopped[i] = True
                    continue
            else:
                options = [s for s in table.symptoms if s not in known and s not in NOT_ASKED]
                target = options[rng.integers(len(options))]
            asked[i] += 1
            if target in records[i]:
                present[i] = _expand(present[i] | {target})
            else:
                absent[i].add(target)
    return {"n": int(len(records)), "steps": steps}


def run(data_dir: Path = DATA_DIR, model_dir: Path = MODEL_DIR, log=print) -> dict:
    started = time.time()
    frames = load(data_dir)
    table = SymptomTable(freq=learn_frequencies(frames["train"]), diseases=list(DISEASE_IDS), symptoms=list(SYMPTOM_IDS))
    use_ensemble = (model_dir / "ensemble.joblib").exists()
    core = joblib.load(model_dir / ("ensemble.joblib" if use_ensemble else "core.joblib"))
    sets = load_sets(model_dir)
    rng = np.random.default_rng(5)
    validate = _cases(frames["validate"], DDX_SAMPLE["validate"], rng)
    test = _cases(frames["test"], DDX_SAMPLE["test"], rng)

    # how "no" answers are used, chosen on validation simulations: the absent-findings evidence strength and, with the
    # ensemble, the knowledge model's weight while questioning (the only model that reads "no" answers)
    base = dict(core.weights) if use_ensemble else None
    k_weights = KNOWLEDGE_WEIGHTS if use_ensemble else [None]
    tried = []
    for k in k_weights:
        if use_ensemble:
            core.weights = _with_knowledge(base, k)
        for strength in STRENGTHS:
            r = {g: simulate(f, core, table, sets, strength, "info_gain", seed=1, base_weights=base)["steps"][-1]["top1"]
                 for g, f in validate.items()}
            tried.append({"knowledge_weight": k, "strength": strength,
                          **{f"validate_{g}_top1_after_{MAX_QUESTIONS}": v for g, v in r.items()},
                          "score": round((r["real"] + r["ddxplus"]) / 2, 4)})
            log(f"  {tried[-1]}")
    best = max(tried, key=lambda r: r["score"])
    strength, knowledge_weight = best["strength"], best["knowledge_weight"]
    if use_ensemble:
        core.weights = _with_knowledge(base, knowledge_weight)
    log(f"absent-findings strength {strength}, knowledge weight while questioning {knowledge_weight}")

    results = {g: {policy: simulate(f, core, table, sets, strength, policy, seed=2, base_weights=base) for policy in POLICIES}
               for g, f in test.items()}
    report = {"start_symptoms": START_SYMPTOMS, "max_questions": MAX_QUESTIONS, "min_gain_bits": MIN_GAIN,
              "grid": tried, "absent_strength": strength, "knowledge_weight_while_questioning": knowledge_weight,
              "model": "ensemble" if use_ensemble else "core model", "test": results,
              "seconds": round(time.time() - started, 1)}
    table.save(model_dir / "symptom_table.json")
    (model_dir / "questioning.json").write_text(json.dumps({"absent_strength": strength, "answer_weights":
                                                            core.weights if use_ensemble else None}), encoding="utf-8")
    (model_dir / "phase4_report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    return report
