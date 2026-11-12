"""Scores a patient with each trained model and explains the score."""
from __future__ import annotations

import math
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import shap

from .schema import FEATURES, MODEL_SPECS, feature_label, to_model_features, validate_features
from .training import MODEL_DIR

TOP_DRIVERS = 5


def _sigmoid(x: float) -> float:
    return 1.0 / (1.0 + math.exp(-x))


class RiskModel:
    """One condition's model plus what is needed to explain it."""

    def __init__(self, artifact: dict):
        self.condition: str = artifact["condition"]
        self.spec = MODEL_SPECS[self.condition]
        self.pipeline = artifact["pipeline"]
        self.model_type: str = artifact["model_type"]
        self.features: list[str] = artifact["features"]
        self.ranges: dict[str, list[float]] = artifact["ranges"]
        self.card: dict = artifact["card"]
        self.reference: dict[str, float] = artifact["reference"]
        if self.model_type == "gradient_boosting":
            # Preprocessing hands the model plain numbers. Newer xgboost releases default `enable_categorical` to True, and
            # shap >= 0.52 then refuses to explain the model, so every request would fail.
            self.pipeline.named_steps["model"].set_params(enable_categorical=False)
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

    def _contributions(self, row: pd.DataFrame) -> tuple[float, np.ndarray]:
        """Returns (baseline log-odds, per-feature log-odds contributions).

        The baseline is a typical patient without the condition, so a positive contribution means the
        value looks more like a patient with the condition than that reference does.
        """
        preprocess = self.pipeline[:-1]  # imputation, log transform and scaling: everything before the model
        prepared = preprocess.transform(row)
        if self._tree_explainer is not None:
            values = self._tree_explainer.shap_values(prepared)[0]
            return float(np.ravel(self._tree_explainer.expected_value)[0]), np.asarray(values, dtype=float)

        model = self.pipeline.named_steps["model"]
        reference = preprocess.transform(pd.DataFrame([self.reference], columns=self.features))[0]
        coefficients = model.coef_[0]
        return float(model.intercept_[0] + coefficients @ reference), coefficients * (prepared[0] - reference)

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

        # Missing inputs are filled with the healthy reference, not with a median of all training rows. A median
        # over a mix of patients and non-patients can itself push the score toward disease, and would do so
        # invisibly. With the reference, a missing value contributes nothing and the UI lists it.
        row = pd.DataFrame([{name: model_inputs.get(name, self.reference[name]) for name in self.features}], columns=self.features)
        probability = float(self.pipeline.predict_proba(row)[0, 1])
        _, contributions = self._contributions(row)

        imputed = [name for name in self.features if name not in model_inputs]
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
            "prevalence": round(self.card["positives"] / self.card["rows"], 4),
            "drivers": drivers[:TOP_DRIVERS],
            "imputed": [feature_label(name) for name in imputed],
            "applicabilityNotes": self._applicability_notes(model_inputs),
            "outOfRange": [
                {"feature": feature_label(name), "value": model_inputs[name], "trainingRange": [round(low, 1), round(high, 1)]}
                for name, (low, high) in self.ranges.items()
                if name in model_inputs and not low <= model_inputs[name] <= high and name != "male"
            ],
        }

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
        return {
            "type": self.model_type,
            "trainedOn": self.card["dataset"],
            "rows": self.card["rows"],
            "cvAuc": self.card["nested_auc"],
            "trainedAt": self.card["trained_on"],
            "caveat": self.card["caveat"],
            "driversComparedWith": "a typical patient without this condition in the training data",
        }


class RiskEngine:
    def __init__(self, model_dir: Path = MODEL_DIR):
        self.models = {
            condition: RiskModel(joblib.load(model_dir / f"{condition}.joblib"))
            for condition in MODEL_SPECS
            if (model_dir / f"{condition}.joblib").exists()
        }

    @property
    def missing_models(self) -> list[str]:
        return [condition for condition in MODEL_SPECS if condition not in self.models]

    @property
    def version(self) -> str:
        dates = sorted({model.card["trained_on"] for model in self.models.values()})
        return dates[-1] if dates else "untrained"

    def assess(self, raw_features: dict) -> dict:
        clean, problems, ignored = validate_features(raw_features)
        if problems:
            raise ValueError("; ".join(problems))

        model_inputs = to_model_features(clean)
        return {
            "modelVersion": self.version,
            "ignoredFields": ignored,
            "results": [model.predict(model_inputs) for model in self.models.values()],
        }

    def cards(self) -> dict:
        return {condition: model.card for condition, model in self.models.items()}


__all__ = ["RiskEngine", "RiskModel", "FEATURES"]
