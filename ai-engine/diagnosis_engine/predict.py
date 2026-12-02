"""Loads the trained diagnosis model and answers one case: symptoms (free text), vitals and lab results."""
from __future__ import annotations

import logging
from pathlib import Path

import joblib
import numpy as np

from .evidence import EvidenceModel
from .matcher import SymptomMatcher
from .modeling import IMPLIED_ONLY, expand, to_matrix
from .vocabulary import DISEASE_IDS, DISEASE_LABELS, SYMPTOM_LABELS

logger = logging.getLogger("medpilot.diagnosis")
MODEL_DIR = Path(__file__).resolve().parent.parent / "models"
MIN_SYMPTOMS = 2
TOP = 3


def symptoms_from_vitals(vitals: dict | None) -> list[dict]:
    """Temperature and pulse are symptoms the model was trained on, so they enter as symptoms, not as lab evidence."""
    out: list[dict] = []
    if not vitals:
        return out
    try:
        days = float(vitals["daysAgo"]) if vitals.get("daysAgo") is not None else None
    except (TypeError, ValueError):
        days = None
    if days is not None and days > 3:
        return out
    t, hr = vitals.get("temperatureC"), vitals.get("heartRate")
    try:
        t = float(t) if t is not None else None
        hr = float(hr) if hr is not None else None
    except (TypeError, ValueError):
        return out
    if t is not None:
        if t >= 39.0:
            out.append({"symptom": "fever_high", "from": f"temperature {t:g} C"})
        elif t >= 38.0:
            out.append({"symptom": "fever", "from": f"temperature {t:g} C"})
        elif t >= 37.5:
            out.append({"symptom": "fever_low", "from": f"temperature {t:g} C"})
    if hr is not None and hr > 100:
        out.append({"symptom": "fast_heart_rate", "from": f"heart rate {hr:g}/min"})
    return out


def distinct_count(symptoms: set[str]) -> int:
    """Fever counts once, whether written as fever, high fever or low-grade fever."""
    return len(symptoms - IMPLIED_ONLY) + (1 if "fever" in symptoms and not {"fever_high", "fever_low"} & symptoms else 0)


class DiagnosisEngine:
    def __init__(self, model_dir: Path = MODEL_DIR) -> None:
        self.matcher = SymptomMatcher()
        self.evidence = EvidenceModel()
        self.artifact = None
        path = Path(model_dir) / "diagnosis.joblib"
        if path.exists():
            self.artifact = joblib.load(path)
        else:
            logger.warning("Diagnosis model not found at %s. Run training/train_diagnosis.py.", path)

    @property
    def ready(self) -> bool:
        return self.artifact is not None

    @property
    def version(self) -> str | None:
        return self.artifact["version"] if self.artifact else None

    def card(self) -> dict | None:
        return self.artifact["card"] if self.artifact else None

    def _proba(self, symptoms: set[str]) -> np.ndarray:
        return self.artifact["model"].predict_proba(to_matrix([symptoms]))[0]

    def predict(self, symptoms: list[str] | str, vitals: dict | None = None, labs: list[dict] | None = None) -> dict:
        if not self.ready:
            raise RuntimeError("diagnosis model not loaded")
        matched = self.matcher.match_items(symptoms) if isinstance(symptoms, list) else self.matcher.match_text(symptoms)
        from_vitals = [v for v in symptoms_from_vitals(vitals) if v["symptom"] not in matched.negated]
        present = expand(matched.present | {v["symptom"] for v in from_vitals})
        evidence = self.evidence.evaluate(labs, vitals)

        symptom_report = {
            "used": [{"id": s, "label": SYMPTOM_LABELS[s]} for s in sorted(present, key=SYMPTOM_LABELS.get)],
            "negated": [{"id": s, "label": SYMPTOM_LABELS[s]} for s in sorted(matched.negated, key=SYMPTOM_LABELS.get)],
            "unrecognised": matched.unrecognised,
            "fromVitals": [{"id": v["symptom"], "label": SYMPTOM_LABELS[v["symptom"]], "from": v["from"]} for v in from_vitals],
        }
        base = {
            "modelVersion": self.version,
            "modelType": self.artifact["card"]["selected_model"]["description"],
            "diseasesCovered": [{"id": d, "label": DISEASE_LABELS[d]} for d in DISEASE_IDS],
            "symptoms": symptom_report,
            "evidence": evidence.as_dict(),
        }
        if distinct_count(present) < MIN_SYMPTOMS:
            return {**base, "status": "insufficient_symptoms", "inScope": False,
                    "message": "Fewer than 2 symptoms were recognised, so the model gives no probabilities. "
                               "Add symptoms in plain words (for example: fever, vomiting, joint pain).",
                    "probabilities": [], "top": []}

        p_symptoms = self._proba(present)
        p_final = self.evidence.apply(p_symptoms, evidence.factors)
        order = np.argsort(-p_final)
        threshold = self.artifact["abstention_threshold"]
        abstained = bool(p_final[order[0]] < threshold)

        top = []
        for idx in order[:TOP]:
            disease = DISEASE_IDS[idx]
            top.append({
                "disease": disease,
                "label": DISEASE_LABELS[disease],
                "probability": round(float(p_final[idx]), 4),
                "symptomProbability": round(float(p_symptoms[idx]), 4),
                "symptomFactors": self._symptom_factors(present, idx, p_symptoms),
                "evidenceFactors": [
                    {"name": u["name"], "finding": u["finding"], "factor": next(e["factor"] for e in u["effects"] if e["disease"] == disease)}
                    for u in evidence.used if any(e["disease"] == disease for e in u["effects"])
                ],
                "combinedEvidenceFactor": round(evidence.factors[disease], 4),
            })
        return {
            **base,
            "status": "uncertain" if abstained else "ok",
            "inScope": True,
            "abstained": abstained,
            "abstentionThreshold": threshold,
            "message": (f"No disease reaches {round(threshold * 100)}% probability. The case is uncertain or outside the "
                        "diseases this model covers: use the suggested tests and clinical judgement.") if abstained else None,
            "probabilities": [{"disease": DISEASE_IDS[i], "label": DISEASE_LABELS[DISEASE_IDS[i]], "probability": round(float(p_final[i]), 4)}
                              for i in order],
            "top": top,
        }

    def _symptom_factors(self, present: set[str], idx: int, p_full: np.ndarray, limit: int = 5) -> list[dict]:
        """Leave-one-out: what each entered symptom does to this disease, with that symptom removed and the rest kept.

        `effect` is the change in probability; `oddsRatio` the factor by which the symptom multiplies the odds. The odds
        ratio stays informative when the probability is already near 0 or 1, where the change in probability is tiny.
        """
        rows = []
        # "fever" implied by "high fever" is not a separate entry; a plain "fever" is
        entered = present - IMPLIED_ONLY if {"fever_high", "fever_low"} & present else set(present)
        for s in sorted(entered):
            p_without = float(self._proba(expand(entered - {s}))[idx])
            delta = float(p_full[idx]) - p_without
            odds_ratio = float(np.exp(_logit(float(p_full[idx])) - _logit(p_without)))
            rows.append({"symptom": s, "label": SYMPTOM_LABELS[s], "effect": round(delta, 4), "oddsRatio": round(odds_ratio, 3)})
        rows.sort(key=lambda r: -abs(np.log(r["oddsRatio"])))
        return rows[:limit]


def _logit(p: float, eps: float = 1e-6) -> float:
    p = min(1 - eps, max(eps, p))
    return float(np.log(p / (1 - p)))
