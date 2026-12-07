"""Full evaluation -> results/diagnosis_results.json.
Usage: python -m neural_diagnosis.evaluate --ckpt neural_diagnosis/checkpoints [--smoke]"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import time
from pathlib import Path

import numpy as np
import torch

from . import baselines as bl
from .conformal import fit_thresholds, predict_sets, set_metrics
from .data import age_bin, load_ddxplus, make_splits, stratified_subsample
from .interview import run_interview
from .model import DiagnosisNet, Ensemble, build_tokens, device_setup, fit_temperature, sample_mask
from .train import BETA, GAMMA, LAMBDA, to_device

RES = Path(__file__).resolve().parent / "results"
ALPHA, TAU, QMAX = 0.10, 0.90, 30


def metrics(P: np.ndarray, y: np.ndarray, severe_patient: np.ndarray, u=None) -> dict:
    n, C = P.shape
    top = np.argsort(-P, axis=1)
    top1 = float((top[:, 0] == y).mean())
    top3 = float((top[:, :3] == y[:, None]).any(1).mean())
    sens = float((top[severe_patient, 0] == y[severe_patient]).mean()) if severe_patient.any() else None
    oh = np.zeros_like(P)
    oh[np.arange(n), y] = 1
    brier = float(((P - oh) ** 2).sum(1).mean())
    conf, pred = P.max(1), top[:, 0]
    bins = np.linspace(0, 1, 16)
    ece = 0.0
    for lo, hi in zip(bins[:-1], bins[1:]):
        m = (conf > lo) & (conf <= hi)
        if m.any():
            ece += m.mean() * abs((pred[m] == y[m]).mean() - conf[m].mean())
    return {"top1": top1, "top3": top3, "sens_severe": sens, "brier": brier, "ece": float(ece),
            "uncertainty": None if u is None else float(np.mean(u))}


def load_ensemble(ckpt: Path, dev) -> list[DiagnosisNet]:
    nets = []
    for f in sorted(ckpt.glob("net*.pt")):
        blob = torch.load(f, map_location=dev)
        cfg = blob["cfg"]
        net = DiagnosisNet(cfg["n_features"], cfg["n_groups"], torch.zeros(cfg["n_features"], dtype=torch.long),
                           n_diseases=cfg["n_diseases"], d=cfg["d"], heads=cfg["heads"], layers=cfg["layers"],
                           latent=cfg["latent"], ff=cfg["ff"], dropout=cfg["dropout"]).to(dev)
        net.load_state_dict(blob["state"])
        net.eval()
        nets.append(net)
    return nets


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--ckpt", default=str(Path(__file__).resolve().parent / "checkpoints"))
    ap.add_argument("--smoke", action="store_true")
    ap.add_argument("--split-seed", type=int, default=0)
    ap.add_argument("--cal-cap", type=int, default=150)
    ap.add_argument("--test-cap", type=int, default=40)
    ap.add_argument("--xgb-rounds", type=int, default=120)
    ap.add_argument("--out", default=str(RES / "diagnosis_results.json"))
    a = ap.parse_args()
    t_start = time.time()
    dev = device_setup()
    data = load_ddxplus()
    names, sev = data["diseases"], data["severity"]
    y_all = data["y"]
    sp = make_splits(len(y_all), a.split_seed)
    T = to_device(data, dev)
    nets = load_ensemble(Path(a.ckpt), dev)
    meta = json.load(open(Path(a.ckpt) / "meta.json"))
    ens = Ensemble(nets)
    C = len(names)

    def tens(idx):
        i = torch.as_tensor(idx, device=dev)
        return T["X"][i], T["init"][i], T["age"][i], T["sex"][i], T["y"][i]

    # --- temperature on validation (random partial states) ---
    Xv, iv, av, sv, yv = tens(sp["val"])
    Sv = sample_mask(Xv, iv, torch.Generator(device=dev).manual_seed(7))
    ens.T = fit_temperature(ens.per_model_probs(Sv, Xv.long(), av, sv), yv)
    print("temperature", ens.T, flush=True)

    # --- neural / baselines partial-answer table on the test split ---
    Xt, it, at, st, yt = tens(sp["test"])
    y_np = yt.cpu().numpy()
    sev_patient = sev[y_np] <= 2
    nb = bl.NaiveBayes().fit(data["X"][sp["train"]], data["age"][sp["train"]], data["sex"][sp["train"]],
                             y_all[sp["train"]], C)
    t0 = time.time()
    xgb_clf = None
    try:
        xgb_clf = bl.train_xgboost(data["X"][sp["train"]], data["init"][sp["train"]], data["age"][sp["train"]],
                                   data["sex"][sp["train"]], y_all[sp["train"]], C, rounds=a.xgb_rounds)
    except Exception as e:  # recorded in RUNLOG by the caller via the JSON note
        print("XGBOOST FAILED", repr(e), flush=True)
    xgb_secs = time.time() - t0
    table, states = [], {}
    for n_show in (3, 10, None):
        label = "all" if n_show is None else n_show
        g = torch.Generator(device=dev).manual_seed(11)
        S = bl.positives_only_mask(Xt, it, n_show, g)
        states[label] = S
        V = Xt.long()
        p, u = ens.probs(S, V, at, st)
        table.append({"model": "neural", "answers_shown": label,
                      **metrics(p.cpu().numpy(), y_np, sev_patient, u.cpu().numpy())})
        Sn = S.cpu().numpy()
        Vn = Xt.cpu().numpy()
        if xgb_clf is not None:
            px = xgb_clf.predict_proba(bl.partial_features(Sn, Vn, data["age"][sp["test"]], data["sex"][sp["test"]]))
            table.append({"model": "xgboost", "answers_shown": label, **metrics(px, y_np, sev_patient)})
        pn = nb.predict_proba(Sn, Vn, data["age"][sp["test"]], data["sex"][sp["test"]])
        table.append({"model": "naive_bayes", "answers_shown": label, **metrics(pn, y_np, sev_patient)})
        print("table", label, flush=True)

    # --- interview: calibration + test subsamples ---
    val_nat = np.random.default_rng(3).choice(sp["val"], size=min(3000, len(sp["val"])), replace=False)
    cal_pool = np.concatenate([sp["cal"], np.setdiff1d(sp["val"], val_nat)])  # val not used for T joins calibration
    cal_idx = stratified_subsample(y_all, cal_pool, a.cal_cap, 21)
    test_idx = stratified_subsample(y_all, sp["test"], a.test_cap, 22)
    Xc, ic, ac, sc_, yc = tens(cal_idx)
    Xe, ie, ae, se, ye = tens(test_idx)
    yc_np, ye_np = yc.cpu().numpy(), ye.cpu().numpy()
    table_sets, cov_int, pooled_info, secs_int = {}, {}, {}, {}
    # temperature refit on interview-visited states of a natural-mix validation sample (fixes overconfidence)
    T_random_masks = ens.T
    Xn_, in_, an_, sn_, yn_ = tens(val_nat)
    temps = {}
    for policy in ("random", "greedy_eig"):
        ens.T = T_random_masks
        _, _, Sf, Vf = run_interview(ens, Xn_, in_, an_, sn_, policy, TAU, QMAX, seed=4, return_states=True)
        temps[policy] = fit_temperature(ens.per_model_probs(Sf, Vf, an_, sn_), yn_)
        print("interview temperature", policy, temps[policy], flush=True)
    for policy in ("random", "greedy_eig"):
        t0 = time.time()
        ens.T = temps[policy]
        pc, qc = run_interview(ens, Xc, ic, ac, sc_, policy, TAU, QMAX, seed=1)
        pe, qe = run_interview(ens, Xe, ie, ae, se, policy, TAU, QMAX, seed=2)
        thr, rare = fit_thresholds(pc.cpu().numpy(), yc_np, ALPHA)
        pe_np = pe.cpu().numpy()
        raw = set_metrics(predict_sets(pe_np, thr), ye_np, names)
        m = set_metrics(predict_sets(pe_np, thr, ensure_nonempty=True), ye_np, names)
        stopped = (qe < QMAX).cpu().numpy()
        correct = pe_np.argmax(1) == ye_np
        m = {"mean_questions": float(qe.float().mean()), "mean_questions_calibration": float(qc.float().mean()),
             "stopped_at_tau_rate": float(stopped.mean()), **m,
             "empty_set_rate_before_fix": raw["empty_set_rate"],
             "overall_coverage_before_nonempty_fix": raw["overall_coverage"],
             "temperature_used": temps[policy],
             "top1_after_interview": float(correct.mean()),
             "top1_among_stopped_at_tau": float(correct[stopped].mean()) if stopped.any() else None,
             "mean_top_prob_among_stopped": float(pe_np.max(1)[stopped].mean()) if stopped.any() else None}
        table_sets[policy] = m
        cov_int[policy] = m["overall_coverage"]
        pooled_info[policy] = [names[c] for c in rare]
        secs_int[policy] = time.time() - t0
        print("interview", policy, f"{secs_int[policy]:.0f}s", m["mean_questions"], m["overall_coverage"], flush=True)
    ens.T = T_random_masks
    below = {p: sorted(k for k, v in table_sets[p]["coverage_per_disease"].items() if v is not None and v < 1 - ALPHA)
             for p in table_sets}

    # --- extras: sets with fixed partial states and a disease-mix shift check ---
    extra = {}
    Xcal, ical, acal, scal, ycal = tens(sp["cal"])
    ycal_np = ycal.cpu().numpy()
    rng = np.random.default_rng(5)
    for label in (3, "all"):
        g = torch.Generator(device=dev).manual_seed(13)
        Sc = bl.positives_only_mask(Xcal, ical, None if label == "all" else label, g)
        pc = ens.probs(Sc, Xcal.long(), acal, scal)[0].cpu().numpy()
        pt = ens.probs(states[label], Xt.long(), at, st)[0].cpu().numpy()
        thr, rare = fit_thresholds(pc, ycal_np, ALPHA)
        scores = 1 - pc[np.arange(len(ycal_np)), ycal_np]
        k = int(np.ceil((len(scores) + 1) * (1 - ALPHA)))
        marg = np.full(C, np.sort(scores)[k - 1])
        res = {"class_conditional": set_metrics(predict_sets(pt, thr, True), y_np, names),
               "marginal_split_conformal": set_metrics(predict_sets(pt, marg, True), y_np, names)}
        mixes = {"test_mix": np.ones(len(y_np), bool)}
        for mix_name, w in (("uniform_disease_mix", 1.0 / np.bincount(y_np, minlength=C)[y_np]),
                            ("severe_only_mix", (sev[y_np] <= 2).astype(float))):
            mixes[mix_name] = rng.choice(len(y_np), size=5000, p=w / w.sum())
        shift = {}
        for mix_name, ix in mixes.items():
            shift[mix_name] = {nm: float(predict_sets(pt[ix], q, True)[np.arange(len(ix)), y_np[ix]].mean())
                               for nm, q in (("class_conditional", thr), ("marginal", marg))}
        extra[f"sets_answers_{label}"] = {
            "class_conditional": {k: v for k, v in res["class_conditional"].items() if k != "coverage_per_disease"},
            "marginal": {k: v for k, v in res["marginal_split_conformal"].items() if k != "coverage_per_disease"},
            "worst_disease_cov_class_conditional": res["class_conditional"]["worst_disease_coverage"],
            "worst_disease_cov_marginal": res["marginal_split_conformal"]["worst_disease_coverage"],
            "mix_shift_overall_coverage": shift, "always_listed_diseases": [names[c] for c in rare]}

    tests = RES / "tests_status.json"
    ts = json.load(open(tests)) if tests.exists() else {"passed": None, "defined": None}
    out = {
        "table_neural": table,
        "table_sets": table_sets,
        "scalars": {
            "run_kind": "smoke" if a.smoke else "full",
            "K": len(nets), "seeds": meta["seeds"], "epochs": meta["epochs"],
            "training_seconds_per_network": meta["seconds"],
            "gamma": GAMMA, "lambda": LAMBDA, "beta": BETA, "tau": TAU, "alpha": ALPHA, "q_max": QMAX,
            "temperature": ens.T, "temperature_interview": temps, "split_seed": a.split_seed,
            "conformal_score": "1 - p_c(x), class-conditional split conformal (infinite threshold, i.e. always listed, for diseases with < 10 calibration patients)",
            "split_sizes": {k: int(len(v)) for k, v in sp.items()},
            "interview_calibration_patients": int(len(cal_idx)), "interview_test_patients": int(len(test_idx)),
            "severity_direction_checked": "yes: level 1 = most severe (Anaphylaxis, Ebola, NSTEMI/STEMI, laryngospasm, pulmonary oedema are level 1; panic attack, URTI are level 5); weight 1+gamma*(5-s)/4 gives level 1 the largest weight",
            "vocab_size": len(data["features"]), "n_question_groups": data["n_groups"],
            "coverage_under_interview": cov_int,
            "diseases_below_target": below,
            "n_eval_patients": int(len(test_idx)),
            "n_table_test_patients": int(len(y_np)),
            "device": str(dev) + (" " + torch.cuda.get_device_name(0) if dev.type == "cuda" else ""),
            "tests_passed": ts.get("passed"), "tests_defined": ts.get("defined"),
            "run_date": dt.date.today().isoformat(),
            "xgboost_trained": xgb_clf is not None, "xgboost_train_seconds": xgb_secs, "xgboost_rounds": a.xgb_rounds,
            "interview_seconds": secs_int, "always_listed_diseases_in_interview_calibration": pooled_info,
            "eval_seconds_total": time.time() - t_start,
        },
        "extra": extra,
    }
    json.dump(out, open(a.out, "w"), indent=1)
    print("wrote", a.out, flush=True)


if __name__ == "__main__":
    main()
