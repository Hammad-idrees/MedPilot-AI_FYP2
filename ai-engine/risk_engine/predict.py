"""Scores a patient with each trained model and explains the score."""
from __future__ import annotations

from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import shap

from .imputation import donor_range
from .schema import CROSSCHECK_SPECS, FEATURES, MODEL_SPECS, feature_label, to_model_features, validate_features
from .training import MODEL_DIR
from .uncertainty import INTERVAL_LEVEL, interval

TOP_DRIVERS = 5


class RiskModel:
    """One model plus what is needed to explain it, to put an interval on it and to say what was estimated."""

    def __init__(self, artifact: dict):
        self.key: str = artifact.get("key", artifact["condition"])
        self.condition: str = artifact["condition"]
        self.spec = MODEL_SPECS.get(self.key) or CROSSCHECK_SPECS[self.key]
        self.pipeline = artifact["pipeline"]
        self.model_type: str = artifact["model_type"]
        self.features: list[str] = artifact["features"]
        self.ranges: dict[str, list[float]] = artifact["ranges"]
        self.card: dict = artifact["card"]
        self.reference: dict[str, float] = artifact["reference"]
        self.calibrator = artifact["calibrator"]
        self.bootstrap_models: list = artifact["bootstrap_models"]
        self.training_rows: pd.DataFrame = artifact["training_rows"]
        if self.model_type == "gradient_boosting":
            # Preprocessing hands the model plain numbers. Newer xgboost releases default `enable_categorical` to True, and
            # shap >= 0.52 then refuses to explain the model, so every request would fail.
            self.pipeline.named_steps["model"].set_params(enable_categorical=False)
            for model in self.bootstrap_models:
                model.named_steps["model"].set_params(enable_categorical=False)
        self._imputer = self.pipeline[0]
        self._tail = self.pipeline[1:]  # everything after imputation
        self._groups = self._feature_groups()
        self._tree_explainer = (
            shap.TreeExplainer(
                self.pipeline.named_steps["model"],
                data=artifact["background"],
                feature_perturbation="interventional",
                model_output="raw",
            )
            if self.model_type == "gradient_boosting"
            else None
        )

    def _feature_groups(self) -> np.ndarray | None:
        """For the spline model, which input each expanded column belongs to (None when columns are the inputs)."""
        if self.model_type != "spline_logistic":
            return None
        expand = self.pipeline.named_steps["expand"]
        smooth, binary = expand.transformers_[0][2], expand.transformers_[1][2]
        per_feature = expand.named_transformers_["spline"].n_features_out_ // max(len(smooth), 1)
        return np.array([i for i in smooth for _ in range(per_feature)] + list(binary))

    def _contributions(self, row: pd.DataFrame) -> tuple[float, np.ndarray]:
        """Returns (baseline log-odds, per-feature log-odds contributions) of the model's raw score.

        The baseline is a typical patient without the condition, so a positive contribution means the
        value looks more like a patient with the condition than that reference does.
        """
        preprocess = self.pipeline[:-1]  # imputation, transforms and scaling: everything before the model
        prepared = preprocess.transform(row)
        if self._tree_explainer is not None:
            values = self._tree_explainer.shap_values(prepared)[0]
            return float(np.ravel(self._tree_explainer.expected_value)[0]), np.asarray(values, dtype=float)

        model = self.pipeline.named_steps["model"]
        reference = preprocess.transform(pd.DataFrame([self.reference], columns=self.features))[0]
        terms = model.coef_[0] * (prepared[0] - reference)
        if self._groups is not None:
            terms = np.array([terms[self._groups == i].sum() for i in range(len(self.features))])
        return float(model.intercept_[0] + model.coef_[0] @ reference), terms

    def _score(self, frame: pd.DataFrame) -> np.ndarray:
        """Calibrated probabilities for rows that may contain missing values (the imputer fills them)."""
        return self.calibrator.apply(self._tail.predict_proba(self._imputer.transform(frame))[:, 1])

    def _interval(self, imputed_row: np.ndarray, point: float) -> dict:
        raw = np.array([model.predict_proba(imputed_row)[0, 1] for model in self.bootstrap_models])
        return interval(self.calibrator.apply(raw), point, INTERVAL_LEVEL)

    def _imputed_inputs(self, model_inputs: dict, imputed_row: np.ndarray) -> list[dict]:
        return [
            {"feature": name, "label": feature_label(name), "estimate": round(float(imputed_row[0, index]), 2)}
            for index, name in enumerate(self.features)
            if name not in model_inputs
        ]

    def predict(self, model_inputs: dict) -> dict:
        counted = self.spec.get("count_features", self.features)
        present = [name for name in counted if name in model_inputs]
        missing_required = [name for name in self.spec["required"] if name not in model_inputs]
        base = {"condition": self.condition, "label": self.spec["label"], "model": self._model_info()}

        if missing_required or len(present) < self.spec["min_present"]:
            return {
                **base,
                "status": "insufficient_data",
                "missing": [feature_label(name) for name in self.features if name not in model_inputs],
                "message": f"Needs at least {self.spec['min_present']} of {len(counted)} measurements"
                + (f", including {', '.join(feature_label(n) for n in missing_required)}" if missing_required else ""),
            }

        # A missing input is estimated from the supplied ones (never silently set to a healthy value) and is reported
        # to the caller, together with the score range over plausible real values for it.
        row = pd.DataFrame([{name: model_inputs.get(name, np.nan) for name in self.features}], columns=self.features)
        imputed_row = self._imputer.transform(row)
        probability = float(self.calibrator.apply(self._tail.predict_proba(imputed_row)[:, 1])[0])
        _, contributions = self._contributions(row)

        imputed = self._imputed_inputs(model_inputs, imputed_row)
        drivers = [
            {
                "feature": name,
                "label": feature_label(name),
                "value": model_inputs[name],
                "contribution": round(float(contribution), 3),
                "direction": "increases" if contribution > 0 else "decreases",
            }
            for name, contribution in zip(self.features, contributions)
            if name in model_inputs and abs(contribution) > 1e-6
        ]
        drivers.sort(key=lambda d: abs(d["contribution"]), reverse=True)

        return {
            **base,
            "status": "ok",
            "probability": round(probability, 4),
            "probabilityInterval": self._interval(imputed_row, probability),
            "prevalence": round(self._prevalence(), 4),
            "drivers": drivers[:TOP_DRIVERS],
            "imputed": [item["label"] for item in imputed],
            "imputedInputs": imputed,
            "imputationRange": donor_range(self._score, self.training_rows, row) if imputed else None,
            "applicabilityNotes": self._applicability_notes(model_inputs),
            "outOfRange": [
                {"feature": feature_label(name), "value": model_inputs[name], "trainingRange": [round(low, 1), round(high, 1)]}
                for name, (low, high) in self.ranges.items()
                if name in model_inputs and not low <= model_inputs[name] <= high and name != "male"
            ],
        }

    def _prevalence(self) -> float:
        """Prevalence on the scale of the model's probabilities: survey-weighted for a model fitted with survey weights."""
        weighting = self.card.get("weighting")
        if weighting and weighting["decision"]["choice"] == "weighted":
            return float(self.card["weightedPrevalence"])
        return self.card["positives"] / self.card["rows"]

    def _applicability_notes(self, model_inputs: dict) -> list[str]:
        """Warnings for patients outside the population the model was trained on."""
        notes = []
        for rule in self.spec.get("applicability", []):
            value = model_inputs.get(rule["feature"])
            if value is None:
                continue
            if ("equals" in rule and value == rule["equals"]) or ("below" in rule and value < rule["below"]):
                notes.append(rule["note"])
        return notes

    def _model_info(self) -> dict:
        reliability = self.card.get("reliability", {}).get("after", {})
        weighting = self.card.get("weighting")
        if weighting and weighting["decision"]["choice"] == "weighted":  # calibration on the basis the probabilities are meant for
            reliability = self.card["reliability"]["weighted"]["after"]
        return {
            "type": self.model_type,
            "trainedOn": self.card["dataset"],
            "rows": self.card["rows"],
            "cvAuc": self.card["nested_auc"],
            "trainedAt": self.card["trained_on"],
            "caveat": self.card["caveat"],
            "driversComparedWith": "a typical patient without this condition in the training data",
            "calibration": {key: reliability.get(key) for key in ("calibrationSlope", "calibrationIntercept", "brier", "maxBinGap")},
            "externalValidation": self.card.get("externalValidationSummary"),
        }


class RiskEngine:
    def __init__(self, model_dir: Path = MODEL_DIR):
        self.models = {
            condition: RiskModel(joblib.load(model_dir / f"{condition}.joblib"))
            for condition in MODEL_SPECS
            if (model_dir / f"{condition}.joblib").exists()
        }
        self.cross_checks = {
            spec["condition"]: RiskModel(joblib.load(model_dir / f"{key}.joblib"))
            for key, spec in CROSSCHECK_SPECS.items()
            if (model_dir / f"{key}.joblib").exists()
        }

    @property
    def missing_models(self) -> list[str]:
        return [condition for condition in MODEL_SPECS if condition not in self.models]

    @property
    def version(self) -> str:
        dates = sorted({model.card["trained_on"] for model in self.models.values()})
        return dates[-1] if dates else "untrained"

    def _result(self, model: RiskModel, model_inputs: dict) -> dict:
        result = model.predict(model_inputs)
        check = self.cross_checks.get(model.condition)
        if check is not None:
            result["crossCheck"] = check.predict(model_inputs)
        return result

    def assess(self, raw_features: dict) -> dict:
        clean, problems, ignored = validate_features(raw_features)
        if problems:
            raise ValueError("; ".join(problems))

        model_inputs = to_model_features(clean)
        return {
            "modelVersion": self.version,
            "ignoredFields": ignored,
            "results": [self._result(model, model_inputs) for model in self.models.values()],
        }

    def cards(self) -> dict:
        cards = {condition: dict(model.card) for condition, model in self.models.items()}
        for condition, check in self.cross_checks.items():
            if condition in cards:
                cards[condition]["crossCheck"] = check.card
        return cards


__all__ = ["RiskEngine", "RiskModel", "FEATURES"]
