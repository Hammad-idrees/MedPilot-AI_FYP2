"""External validation: each model is tested on a data source it was not developed on.

Development data and test data differ in population, in how the label was defined and sometimes in how an input was
measured. The results therefore describe transport to a different setting, not accuracy in a Pakistani clinic.
Metrics are only reported where there are at least 50 events and 50 non-events; that rule counts the UNWEIGHTED events and
non-events of the subgroup (survey weights do not make a thin subgroup informative).

Where the test data is NHANES the 95% intervals are design-based (PSUs resampled within strata with the Rao-Wu correction, see
survey.py); the naive patient-bootstrap interval and the plain with-replacement PSU interval are kept beside them for comparison. Subgroups are domains of the full sample: the PSU resampling
is done on all analysed adults and the subgroup's rows are then picked out, as survey practice requires.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Callable

import numpy as np
import pandas as pd
from sklearn.base import clone
from sklearn.metrics import roc_auc_score

from .candidates import build_candidate
from .datasets import load_condition
from .metrics import MIN_EVENTS_FOR_METRICS, bootstrap_ci, reliability_table, replicate_ci, reportable, summarise, summarise_weighted
from .nhanes import labelled, load_nhanes
from .predict import RiskModel
from .schema import CROSSCHECK_SPECS, MODEL_SPECS
from .survey import SurveyDesign
from .weighted import fit_weighted

BOOTSTRAP_REPEATS = 200
PIMA_TO_NHANES = {"glucose": "fastingGlucose"}  # the Pima glucose is a 2-hour OGTT value; NHANES has fasting glucose
SLOPE_TOLERANCE = 0.2
SHIFT_TOLERANCE = 0.3
BASELINE_FEATURES = {"diabetes": ["age", "bmi"], "heart": ["age", "male"], "kidney": ["age", "diastolicBp"]}

Predictor = Callable[[pd.DataFrame], np.ndarray]


def _subsets(frame: pd.DataFrame) -> dict[str, np.ndarray]:
    male, asian = frame["male"].to_numpy() == 1, frame["asian"].to_numpy() == 1
    return {
        "all adults": np.ones(len(frame), dtype=bool),
        "women": ~male,
        "men": male,
        "non-Hispanic Asian": asian,
        "other ethnicity": ~asian,
        "non-Hispanic Asian women": asian & ~male,
    }


@dataclass(frozen=True)
class SurveyContext:
    """Survey weights and bootstrap replicate multipliers (repeats x rows) for the rows of one NHANES test."""

    weights: np.ndarray
    simple: np.ndarray  # PSUs resampled with replacement within strata, n draws (biased narrow; shown for comparison)
    rao_wu: np.ndarray  # n - 1 draws per stratum, rescaled by n / (n - 1) (the reported interval)

    @classmethod
    def from_frame(cls, frame: pd.DataFrame) -> "SurveyContext":
        design = SurveyDesign.from_frame(frame)
        return cls(frame["weight"].to_numpy(dtype=float), design.replicate_weights(BOOTSTRAP_REPEATS, 11, "simple"), design.replicate_weights(BOOTSTRAP_REPEATS, 11, "rao_wu"))

    def subset(self, mask: np.ndarray) -> "SurveyContext":
        return SurveyContext(self.weights[mask], self.simple[:, mask], self.rao_wu[:, mask])


def _report(y: np.ndarray, p: np.ndarray, with_bins: bool, survey: SurveyContext | None = None, extras: bool = False) -> dict:
    """Metrics for one subgroup. `extras` (all-adults rows) adds the weighted summary and the plain with-replacement PSU interval."""
    if not reportable(y):
        return {"status": "not reported", "n": int(len(y)), "events": int(y.sum()), "reason": f"fewer than {MIN_EVENTS_FOR_METRICS} events or non-events (unweighted counts)"}
    naive = bootstrap_ci(y, p, BOOTSTRAP_REPEATS)
    result = {"status": "reported", **summarise(y, p)}
    if survey is None:
        result.update(ci95=naive, ciMethod="patient bootstrap (no survey design in this data)")
    else:
        result.update(ci95=replicate_ci(y, p, survey.rao_wu), ci95Naive=naive, ciMethod="design bootstrap, Rao-Wu (PSUs resampled within strata, n - 1 draws)")
        if extras:
            result["ci95Simple"] = replicate_ci(y, p, survey.simple)
            result["weighted"] = {**summarise_weighted(y, p, survey.weights), "ci95": replicate_ci(y, p, survey.rao_wu, survey.weights)}
    if with_bins:
        result["reliability"] = reliability_table(y, p)
    return result


def _auc_difference(y: np.ndarray, model: np.ndarray, baseline: np.ndarray, seed: int = 5, survey: SurveyContext | None = None) -> dict | None:
    """Paired bootstrap interval for AUROC(model) - AUROC(baseline): design-based with a survey, else patient resampling."""
    if not reportable(y):
        return None
    point = roc_auc_score(y, model) - roc_auc_score(y, baseline)
    gaps = []
    if survey is None:
        rng = np.random.default_rng(seed)
        for _ in range(BOOTSTRAP_REPEATS):
            index = rng.integers(0, len(y), len(y))
            if len(np.unique(y[index])) == 2:
                gaps.append(roc_auc_score(y[index], model[index]) - roc_auc_score(y[index], baseline[index]))
    else:
        for row in survey.rao_wu:
            keep = row > 0
            if len(np.unique(y[keep])) == 2:
                gaps.append(roc_auc_score(y[keep], model[keep], sample_weight=row[keep]) - roc_auc_score(y[keep], baseline[keep], sample_weight=row[keep]))
    return {"difference": round(float(point), 3), "ci95": [round(float(np.percentile(gaps, 2.5)), 3), round(float(np.percentile(gaps, 97.5)), 3)]}


def _evaluate(name: str, description: str, notes: list[str], frame: pd.DataFrame, y: np.ndarray, model_p: np.ndarray, baseline_p: np.ndarray, baseline_name: str, only_all: bool = False, survey: SurveyContext | None = None) -> dict:
    subsets = {label: mask for label, mask in _subsets(frame).items() if label == "all adults" or not only_all}
    return {
        "test": name,
        "description": description,
        "notes": notes,
        "baseline": baseline_name,
        "subsets": {
            label: {
                "model": _report(y[mask], model_p[mask], with_bins=(label == "all adults"), survey=survey and survey.subset(mask), extras=(label == "all adults")),
                "baseline": _report(y[mask], baseline_p[mask], with_bins=False, survey=survey and survey.subset(mask)),
                "aucDifference": _auc_difference(y[mask], model_p[mask], baseline_p[mask], survey=survey and survey.subset(mask)),
            }
            for label, mask in subsets.items()
        },
    }


def _eligible(model: RiskModel, frame: pd.DataFrame) -> pd.Series:
    """Rows the deployed model would score: required inputs present and at least `min_present` measurements."""
    counted = model.spec.get("count_features", model.features)
    enough = frame[counted].notna().sum(axis=1) >= model.spec["min_present"]
    return enough & frame[model.spec["required"]].notna().all(axis=1)


def _fit_refit(features: list[str], model_type: str, spec: dict, x: pd.DataFrame, y: pd.Series, weights: np.ndarray | None = None) -> Predictor:
    """The model family refitted on the inputs both sources share (used when the source lacks some inputs), weighted if given."""
    sub = {**spec, "features": features, "monotone_increasing": [f for f in spec.get("monotone_increasing", []) if f in features],
           "monotone_decreasing": [f for f in spec.get("monotone_decreasing", []) if f in features]}
    pipeline = build_candidate(sub, model_type)
    fitted = clone(pipeline).fit(x[features], y) if weights is None else fit_weighted(pipeline, x[features], y, weights)
    return lambda frame: fitted.predict_proba(frame[features])[:, 1]


def _baseline(features: list[str], x: pd.DataFrame, y: pd.Series, weights: np.ndarray | None = None) -> Predictor:
    pipeline = build_candidate({"features": features}, "logistic_regression")
    fitted = clone(pipeline).fit(x[features], y) if weights is None else fit_weighted(pipeline, x[features], y, weights)
    return lambda frame: fitted.predict_proba(frame[features])[:, 1]


def _primary_vs_nhanes(model: RiskModel, condition: str, label: str, mapping: dict, name: str, description: str, notes: list[str]) -> dict:
    frame, y = labelled(label, load_nhanes())
    inputs = frame[[mapping.get(f, f) for f in model.features]].copy()
    inputs.columns = model.features
    keep = _eligible(model, inputs).to_numpy()
    frame, inputs, y = frame[keep].reset_index(drop=True), inputs[keep].reset_index(drop=True), y[keep].reset_index(drop=True)
    dev_x, dev_y = load_condition(condition)
    base_features = BASELINE_FEATURES[condition]
    baseline = _baseline(base_features, dev_x, dev_y)
    baseline_inputs = inputs[base_features].copy()
    return _evaluate(name, description, notes, frame, y.to_numpy(), model._score(inputs), baseline(baseline_inputs), "+".join(base_features) + " logistic regression fitted on the development data", survey=SurveyContext.from_frame(frame))


def _nhanes_model_vs_development(key: str, model: RiskModel, condition: str, name: str, description: str, notes: list[str]) -> dict:
    """The NHANES model's family, refitted on the inputs shared with the development data, tested on that data."""
    spec = CROSSCHECK_SPECS[key]
    dev_x, dev_y = load_condition(condition)
    shared = [f for f in spec["features"] if f in dev_x.columns and dev_x[f].notna().any()]
    nhanes_x, nhanes_y, nhanes_table = _load_for(key)
    weighting = model.card.get("weighting")  # refit the way the deployed cross-check was fitted, baseline included
    weights = nhanes_table["weight"].to_numpy(dtype=float) if weighting and weighting["decision"]["choice"] == "weighted" else None
    predictor = _fit_refit(shared, model.model_type, spec, nhanes_x, nhanes_y, weights)
    baseline_features = [f for f in BASELINE_FEATURES[condition] if f in shared]
    baseline = _baseline(baseline_features, nhanes_x, nhanes_y, weights)
    dev_frame = dev_x.copy()
    dev_frame["asian"] = 0
    if "male" not in dev_frame:
        dev_frame["male"] = 0 if condition == "diabetes" else np.nan  # the Pima cohort is all women
    shared_note = f"Inputs shared by both sources: {', '.join(shared)}. Ethnicity is not recorded in the development data."
    return _evaluate(name, description, notes + [shared_note], dev_frame, dev_y.to_numpy(), predictor(dev_x), baseline(dev_x), "+".join(baseline_features) + " logistic regression fitted on NHANES", only_all=True)


def _load_for(key: str):
    from .datasets import load_crosscheck

    return load_crosscheck(key)


def run_external_validation(artifacts: dict[str, dict]) -> dict[str, list[dict]]:
    """All external tests, keyed by the model key whose card they belong to."""
    models = {key: RiskModel(artifact) for key, artifact in artifacts.items()}
    results: dict[str, list[dict]] = {key: [] for key in artifacts}
    results["diabetes"].append(
        _primary_vs_nhanes(
            models["diabetes"], "diabetes", "diabetes_a1c", PIMA_TO_NHANES, "Pima model on NHANES",
            "Pima-trained diabetes model applied to NHANES adults with a fasting glucose. Label: doctor-diagnosed diabetes or HbA1c of 6.5% or more.",
            ["The Pima model was trained on women and a 2-hour OGTT glucose; NHANES glucose is a fasting value, so scores for NHANES are expected to be miscalibrated.",
             "Label excludes fasting glucose so the glucose input does not define the label."],
        )
    )
    results["diabetes_nhanes"].append(
        _nhanes_model_vs_development("diabetes_nhanes", models["diabetes_nhanes"], "diabetes", "NHANES model on Pima",
            "NHANES-trained model (refitted on age, BMI and diastolic BP) applied to the Pima women.", ["Pima label: diabetes by WHO criteria within a Pima Indian cohort; ethnicity and prevalence differ greatly from NHANES."])
    )
    results["kidney"].append(
        _primary_vs_nhanes(models["kidney"], "kidney", "kidney_albuminuria", {"glucose": "serumGlucose"}, "UCI kidney model on NHANES, albuminuria",
            "UCI-trained kidney model applied to NHANES adults. Label: urine albumin/creatinine ratio of 30 mg/g or more (independent of the model's inputs).",
            ["The UCI label is clinician-diagnosed CKD in one Indian hospital; the NHANES label is single-measurement albuminuria.", "Serum glucose is not always fasting."])
    )
    results["kidney"].append(
        _primary_vs_nhanes(models["kidney"], "kidney", "kidney_low_egfr", {"glucose": "serumGlucose"}, "UCI kidney model on NHANES, low eGFR (circular)",
            "Same model, label eGFR below 60 (CKD-EPI 2021).",
            ["CIRCULAR: eGFR is computed from creatinine, age and sex, which are model inputs. High AUROC here shows the model reads creatinine, not that it finds disease independently."])
    )
    results["kidney_nhanes"].append(
        _nhanes_model_vs_development("kidney_nhanes", models["kidney_nhanes"], "kidney", "NHANES kidney model on UCI",
            "NHANES-trained model (refitted on the inputs the UCI data share) applied to the UCI patients.", ["UCI controls were selected to be healthy, which inflates AUROC for any model."])
    )
    results["heart"].append(_heart_on_nhanes(models["heart"]))
    results["heart_nhanes"].append(
        _nhanes_model_vs_development("heart_nhanes", models["heart_nhanes"], "heart", "NHANES heart model on statlog",
            "NHANES-trained model (refitted on age, sex, systolic BP, cholesterol) applied to the statlog referral patients.", ["Statlog patients were referred for cardiac evaluation (44% had disease); NHANES labels are self-reported."])
    )
    return results


def _heart_on_nhanes(model: RiskModel) -> dict:
    """The statlog data's family refitted without exertional angina (NHANES does not record it), tested on NHANES."""
    dev_x, dev_y = load_condition("heart")
    shared = [f for f in model.features if f != "exerciseAngina"]
    frame, y = labelled("heart", load_nhanes())
    predictor = _fit_refit(shared, model.model_type, model.spec, dev_x, dev_y)
    keep = frame[["systolicBp", "totalCholesterol"]].notna().all(axis=1).to_numpy()
    frame, y = frame[keep].reset_index(drop=True), y[keep].reset_index(drop=True)
    baseline = _baseline(["age", "male"], dev_x, dev_y)
    return _evaluate("Statlog heart model on NHANES", "Statlog-trained model refitted on age, sex, systolic BP and cholesterol, applied to NHANES adults. Label: self-reported coronary heart disease, angina or heart attack.",
                     ["The deployed heart model also uses exertional angina, which NHANES does not record, so it cannot be tested there; this refit is a proxy.", "Statlog prevalence is 44%, NHANES about 7%: absolute probabilities are expected to be far too high."],
                     frame, y.to_numpy(), predictor(frame), baseline(frame), "age+male logistic regression fitted on statlog", survey=SurveyContext.from_frame(frame))


def _verdict(test: dict) -> str:
    entry = test["subsets"]["all adults"]
    model, baseline, gap = entry["model"], entry["baseline"], entry["aucDifference"]
    if model["status"] != "reported" or gap is None:
        return "not enough events to report"
    parts = [f"AUROC {model['auc']:.2f} (95% CI {model['ci95']['auc'][0]:.2f} to {model['ci95']['auc'][1]:.2f}) on n={model['n']}, {model['events']} events"]
    shift, slope = model["calibrationIntercept"], model["calibrationSlope"]
    if abs(shift) > SHIFT_TOLERANCE:
        parts.append("probabilities " + ("too low" if shift > 0 else "too high") + f" (calibration intercept {shift:+.2f})")
    elif abs(slope - 1) > SLOPE_TOLERANCE:
        parts.append(f"calibration slope {slope:.2f} (risk spread {'too narrow' if slope > 1 else 'too wide'})")
    else:
        parts.append("probabilities roughly calibrated")
    low, high = gap["ci95"]
    parts.append("clearly better than the simple baseline" if low > 0 else "NOT clearly better than the simple baseline" if high >= 0 else "WORSE than the simple baseline")
    return "; ".join(parts)


def attach_validation(artifacts: dict[str, dict]) -> None:
    """Runs every test and stores the full result and a one-line-per-test summary on the model cards."""
    for key, tests in run_external_validation(artifacts).items():
        card = artifacts[key]["card"]
        card["externalValidation"] = tests
        card["externalValidationSummary"] = [{"test": test["test"], "result": _verdict(test), "caveats": test["notes"]} for test in tests]
