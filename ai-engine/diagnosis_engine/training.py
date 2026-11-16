"""Trains the diagnosis model, evaluates it, and writes models/diagnosis.joblib and models/diagnosis_card.json."""
from __future__ import annotations

import hashlib
import json
import time
from dataclasses import replace
from datetime import date
from pathlib import Path

import joblib
import numpy as np

from .data import DDX_FILE, RAW_DIR, load_all, load_ddxplus
from .evaluation import calibration_effect, choose_threshold, cross_dataset, finite, holdout_test, nested_evaluation, tune
from .evidence import RULES_PATH, load_rules
from .modeling import QUICK, SHIFT_TEMPERATURE, Settings, fit_choice_description, fit_model
from .vocabulary import DISEASE_IDS, DISEASES, SYMPTOMS

ROOT = Path(__file__).resolve().parent.parent
MODEL_DIR = ROOT / "models"
# Abstention: the lowest probability at which, on realistic entries (3 symptoms plus one typical of another disease), at
# least this share of answers is right while still answering this share of cases. With 19 look-alike diseases 90% is only
# reachable by calling about half of all entries uncertain, so the target is 80% while answering at least 70%.
ABSTAIN_TARGET_ACCURACY = 0.80
ABSTAIN_MIN_COVERAGE = 0.70

EXAMPLES = [
    {"title": "Fever with aches, no labs", "symptoms": ["high fever", "headache", "body aches", "chills"], "vitals": None, "labs": []},
    {"title": "Same symptoms, low platelets and low WBC", "symptoms": ["high fever", "headache", "body aches", "chills"], "vitals": None,
     "labs": [{"code": "PLT", "name": "Platelets", "value": 68, "unit": "x10^3/uL", "daysAgo": 0},
              {"code": "WBC", "name": "White blood cells", "value": 3.1, "unit": "x10^3/uL", "daysAgo": 0}]},
    {"title": "Fever, vomiting, poor appetite, abdominal pain, no labs", "symptoms": ["fever", "vomiting", "loss of appetite", "abdominal pain"],
     "vitals": None, "labs": []},
    {"title": "Same symptoms, ALT 950 and bilirubin 4.2", "symptoms": ["fever", "vomiting", "loss of appetite", "abdominal pain"], "vitals": None,
     "labs": [{"code": "ALT", "name": "ALT", "value": 950, "unit": "U/L", "daysAgo": 1},
              {"code": "BILT", "name": "Total bilirubin", "value": 4.2, "unit": "mg/dL", "daysAgo": 1}]},
    {"title": "Fever and cough, no labs", "symptoms": ["fever", "cough", "chest pain"], "vitals": None, "labs": []},
    {"title": "Fever and cough, low SpO2, fast breathing, high WBC and CRP", "symptoms": ["fever", "cough", "chest pain"],
     "vitals": {"spo2": 90, "respiratoryRate": 28, "daysAgo": 0},
     "labs": [{"code": "WBC", "name": "White blood cells", "value": 15.2, "unit": "x10^3/uL", "daysAgo": 0},
              {"code": "CRP", "name": "C-reactive protein", "value": 160, "unit": "mg/L", "daysAgo": 0}]},
]


def _version(raw_dir: Path) -> str:
    digest = hashlib.sha256()
    for path in [raw_dir / "dataset.csv", raw_dir / "Symptom2Disease.csv", Path(__file__).with_name("vocabulary.py"),
                 Path(__file__).with_name("data.py"), RULES_PATH, raw_dir / "ddxplus" / DDX_FILE]:
        if path.exists():
            digest.update(path.read_bytes())
    return f"{date.today().isoformat()}-{digest.hexdigest()[:8]}"


def train_diagnosis(model_dir: Path = MODEL_DIR, raw_dir: Path = RAW_DIR, quick: bool = False, log=print) -> dict:
    settings = QUICK if quick else Settings()
    started = time.time()
    frame, data_stats = load_all(raw_dir)
    log(f"data: {len(frame)} cases ({data_stats['itachi']['distinct_cases_used']} itachi, {data_stats['s2d']['cases_used']} Symptom2Disease, "
        f"{data_stats.get('ddxplus', {}).get('train_cases', 0)} DDXPlus); {frame['label'].nunique()} diseases")

    log("nested cross-validation ...")
    nested = nested_evaluation(frame, settings)
    log(f"  selected procedure: top-1 {nested['selected']['top1_accuracy']:.3f}, top-3 {nested['selected']['top3_accuracy']:.3f}")
    # the out-of-fold predictions, kept so the display temperature and the abstention threshold can be re-examined later
    # without repeating the (slow) nested cross-validation
    model_dir.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(model_dir / "diagnosis_evaluation.npz", selected_p=nested["_selected_p"], y=nested["_y"].astype(str),
                        realistic_p=nested["_curve_p"], realistic_y=nested["_curve_y"].astype(str), diseases=np.array(DISEASE_IDS))

    log("tuning the final model on all data ...")
    # this tuning runs alone, so its settings are tried in parallel (the nested folds above already used the cores)
    final = tune(frame, replace(settings, tune_jobs=settings.parallel_folds + 3 if settings.parallel_folds > 1 else 1), seed=2024)
    winner = final["winner"]
    choice = final["choice"][winner]
    model = fit_model(frame, winner, choice["params"], choice["calibration"], settings, seed=2024, ensemble_params=final["ensemble_params"])
    model.shift_temperature = SHIFT_TEMPERATURE  # what the application shows (see modeling.SHIFT_TEMPERATURE)

    log("calibration comparison, cross-dataset tests and the DDXPlus held-out test ...")
    calib = calibration_effect(frame, winner, choice["params"], final["ensemble_params"], settings)
    cross = cross_dataset(frame, settings)
    ddx_holdout = {}
    if (raw_dir / "ddxplus" / DDX_FILE).exists():
        _, ddx_test, _ = load_ddxplus(raw_dir)
        ddx_holdout = holdout_test(model, ddx_test)
        log(f"  DDXPlus held-out patients: top-1 {ddx_holdout['as_recorded']['top1_accuracy']:.3f}, top-3 {ddx_holdout['as_recorded']['top3_accuracy']:.3f}")
    curve = nested["abstention"]["curve_realistic"]
    threshold = choose_threshold(curve, ABSTAIN_TARGET_ACCURACY, ABSTAIN_MIN_COVERAGE)

    provenance_path = raw_dir / "DIAGNOSIS_PROVENANCE.json"
    provenance = json.loads(provenance_path.read_text(encoding="utf-8")) if provenance_path.exists() else {}
    rules = load_rules()
    card = {
        "name": "MedPilot statistical diagnosis model",
        "version": _version(raw_dir),
        "trained_on": date.today().isoformat(),
        "quick_mode": quick,
        "diseases": DISEASES,
        "symptom_count": len(SYMPTOMS),
        "data": {**data_stats, "provenance": provenance},
        "selected_model": {
            "family": winner,
            "params": choice["params"],
            "ensemble_params": final["ensemble_params"] if winner == "ensemble" else None,
            "calibration": choice["calibration"],
            "description": fit_choice_description(winner, choice["params"], choice["calibration"], final["ensemble_params"]),
            "inner_cv_log_loss": round(choice["log_loss"], 4),
            "candidates": {f: {"params": c["params"], "calibration": c["calibration"], "inner_cv_log_loss": round(c["log_loss"], 4)}
                           for f, c in final["choice"].items()},
            "grid_search": final["grid_search"],
            "calibration_search": final["calibration_search"],
        },
        "evaluation": {
            "protocol": (
                f"Nested cross-validation ({settings.outer_folds} outer, {settings.inner_folds} inner folds) over the "
                "Symptom2Disease cases, with the itachi profiles always in training. The inner loop chooses the model family, "
                "its settings and the calibration method by log loss on its held-out cases: as written, reduced to 3 symptoms, "
                "and reduced to 3 symptoms plus one typical of another disease (real presentations overlap); each outer fold "
                "is scored once. Augmentation (which adds such overlapping symptoms) happens after the split, on training rows only."
            ),
            "nested_cv": nested["selected"],
            "model_comparison": nested["families"],
            "mcnemar": nested["mcnemar"],
            "calibration_comparison": calib,
            "robustness_by_symptom_count": nested["robustness"],
            "robustness_with_overlap": nested["robustness_with_overlap"],
            "tempering": nested["tempering"],
            "abstention": {"curve_realistic": curve, "chosen": threshold},
            "profile_recovery_3_symptoms": nested["profile_recovery_3_symptoms"],
            "cross_dataset": cross,
            "ddxplus_holdout": ddx_holdout,
            "matcher_coverage": data_stats["s2d"]["matcher_coverage"],
            "folds": nested["folds"],
        },
        "evidence": {"status": rules["status"], "method": rules["method"],
                     "lab_rules": [r["code"] for r in rules["labs"]], "vital_rules": [r["code"] for r in rules["vitals"]]},
        "limitations": [
            "Training cases are public datasets, not patient records: itachi lists one symptom profile per disease, "
            "and the Symptom2Disease sentences appear to be written to order. Neither comes from Pakistani patients.",
            "Tuberculosis and gastroenteritis exist only in the itachi data; their accuracy is measured only by the optimistic profile-recovery test.",
            "The model has no age, sex, travel, season or duration-of-illness inputs.",
            "Some itachi profiles are clinically odd (common cold always with chest pain and high fever, tuberculosis always with yellow eyes).",
            "The lab and vital-sign likelihood ratios are approximate and await clinical review; the lab update cannot be "
            "validated with these datasets because neither contains lab results.",
            f"Covers {len(DISEASES)} diseases only; any other diagnosis is outside its scope.",
            "DDXPlus patients are synthetic (generated from a medical knowledge base) and its symptom questions were mapped to this "
            "model's symptoms by hand; influenza, bronchitis, viral pharyngitis and acute sinusitis come only from DDXPlus.",
            f"The displayed probabilities are softened with a dataset-shift temperature of {SHIFT_TEMPERATURE} (a clinical assumption, "
            "not learned): the datasets lack the symptom overlap of real patients, so the data-calibrated model claims near-certainty "
            "for classic presentations. Ranking and accuracy are unchanged; on the clean test data the shown probabilities are "
            "therefore deliberately cautious.",
            "Some symptom links are artefacts of the data (for example, Symptom2Disease's urinary infection sentences often mention "
            "fever and headache, so fever with headache alone can rank urinary infection high); such vague entries are reported as uncertain.",
        ],
        "training_seconds": None,
    }
    artifact = {"version": card["version"], "model": model, "abstention_threshold": float(threshold["threshold"]), "card": None}

    model_dir.mkdir(parents=True, exist_ok=True)
    artifact["card"] = finite(card)
    joblib.dump(artifact, model_dir / "diagnosis.joblib")

    # worked examples of the lab update, produced by the saved model exactly as the API will
    from .predict import DiagnosisEngine
    engine = DiagnosisEngine(model_dir)
    examples = []
    for ex in EXAMPLES:
        out = engine.predict(ex["symptoms"], ex["vitals"], ex["labs"])
        examples.append({"title": ex["title"], "symptoms": ex["symptoms"], "vitals": ex["vitals"],
                         "labs": [{k: v for k, v in lab.items() if k != "daysAgo"} for lab in ex["labs"]],
                         "top": [{"disease": t["disease"], "probability": t["probability"], "symptomProbability": t["symptomProbability"]}
                                 for t in out["top"]],
                         "status": out["status"]})
    card["evidence"]["examples"] = examples
    card["training_seconds"] = round(time.time() - started, 1)
    artifact["card"] = finite(card)
    joblib.dump(artifact, model_dir / "diagnosis.joblib")
    (model_dir / "diagnosis_card.json").write_text(json.dumps(artifact["card"], indent=2), encoding="utf-8")
    log(f"saved {model_dir / 'diagnosis.joblib'} in {card['training_seconds']} s")
    return artifact["card"]
