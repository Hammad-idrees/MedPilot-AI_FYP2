"""Lab and vital-sign evidence: a Bayes update of the symptom model's probabilities with likelihood ratios.

Every lab result the caller sends is accounted for: it is either used (with the finding and its factor per disease)
or listed as not used with the reason. Nothing is dropped silently.
"""
from __future__ import annotations

import json
import math
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

from .vocabulary import DISEASE_IDS, DISEASE_LABELS

RULES_PATH = Path(__file__).resolve().parent / "evidence.json"
LEARNED_PATH = Path(__file__).resolve().parent / "evidence_learned.json"
COUNT_UNITS = {"PLT", "WBC"}  # counts reported in several notations; converted to x10^3/uL
# A factor learned from a small bin can be extreme (0 dengue patients among 24 gives x0.02); learned factors are kept in this range.
LEARNED_FACTOR_RANGE = (0.1, 10.0)


def _apply_learned(rules: dict, learned: dict) -> dict:
    """Replaces the estimated factors for one disease with the ones learned from real patients (training/learn_dengue_evidence.py)."""
    disease = learned["disease"]
    lo, hi = LEARNED_FACTOR_RANGE
    for rule in rules["labs"]:
        bins = learned["labs"].get(rule["code"])
        if not bins:
            continue
        for b in rule["bins"]:
            match = next((x for x in bins if x.get("from") == b.get("from") and x.get("below") == b.get("below")), None)
            if match:
                b["factors"] = {**b["factors"], disease: round(min(hi, max(lo, match["factor"])), 2)}
                b["learned"] = {"disease": disease, "factor": match["factor"], "ci95": match["ci95"]}
        rule["basis"] += f" The {disease} factors are learned from real patients: {learned['source']}."
        rule["sources"] = [*rule["sources"], "learned"]
    rules["sources"]["learned"] = f"Learned on {learned['learned_on']} from {learned['source']} (training/learn_dengue_evidence.py)."
    return rules


def load_rules(path: Path = RULES_PATH, learned_path: Path | None = LEARNED_PATH) -> dict:
    rules = json.loads(path.read_text(encoding="utf-8"))
    if learned_path is not None and Path(learned_path).exists():
        rules = _apply_learned(rules, json.loads(Path(learned_path).read_text(encoding="utf-8")))
    return rules


def _unit_key(unit: str | None) -> str:
    return str(unit or "").strip().replace("µ", "u").replace("μ", "u").replace(" ", "")


def _bin_for(value: float, bins: list[dict]) -> dict | None:
    for b in bins:
        if ("from" not in b or value >= b["from"]) and ("below" not in b or value < b["below"]):
            return b
    return None


def _number(value) -> float | None:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


@dataclass
class EvidenceResult:
    used: list[dict] = field(default_factory=list)
    not_used: list[dict] = field(default_factory=list)
    factors: dict[str, float] = field(default_factory=lambda: {d: 1.0 for d in DISEASE_IDS})

    def as_dict(self) -> dict:
        return {"used": self.used, "notUsed": self.not_used,
                "combinedFactors": {d: round(v, 4) for d, v in self.factors.items()}}


class EvidenceModel:
    def __init__(self, rules: dict | None = None) -> None:
        self.rules = rules or load_rules()
        self.labs = {r["code"]: r for r in self.rules["labs"]}
        self.vitals = self.rules["vitals"]
        self.max_factor = float(self.rules["maxCombinedFactor"])
        self.conversions = {_unit_key(k).lower(): v for k, v in self.rules["unitConversions"].items()}

    # ---- unit handling
    def _convert(self, code: str, value: float, unit: str | None) -> tuple[float | None, str | None]:
        rule = self.labs[code]
        key = _unit_key(unit)
        if not key or key.lower() == _unit_key(rule["unit"]).lower():
            return value, None
        if code in COUNT_UNITS and key.lower() in self.conversions:
            return value * self.conversions[key.lower()], None
        return None, f"unit '{unit}' is not the one this rule uses ({rule['unit']})"

    def evaluate(self, labs: list[dict] | None, vitals: dict | None) -> EvidenceResult:
        result = EvidenceResult()
        group_factors: dict[str, dict[str, float]] = {}

        def record(group: str, factors: dict[str, float]) -> None:
            current = group_factors.setdefault(group, {})
            for disease, factor in factors.items():
                # related tests are not independent: per disease keep the factor furthest from 1
                if disease not in current or abs(math.log(factor)) > abs(math.log(current[disease])):
                    current[disease] = factor

        # ---- labs: newest result of each test is used, every other one is reported
        newest: dict[str, dict] = {}
        for lab in labs or []:
            code = str(lab.get("code") or "").strip().upper()
            entry = {"code": code or None, "name": lab.get("name") or code, "value": lab.get("value"), "unit": lab.get("unit"),
                     "daysAgo": lab.get("daysAgo")}
            if code not in self.labs:
                result.not_used.append({**entry, "reason": "the diagnosis model has no rule for this test (it still appears in the lab interpretation)"})
                continue
            days = _number(lab.get("daysAgo"))
            if days is not None and days > self.rules["maxLabAgeDays"]:
                result.not_used.append({**entry, "reason": f"older than {self.rules['maxLabAgeDays']} days, too old for an acute illness"})
                continue
            previous = newest.get(code)
            if previous is None or (_number(previous["daysAgo"]) or 0) > (days or 0):
                if previous is not None:
                    result.not_used.append({**previous, "reason": "a newer result of the same test was used"})
                newest[code] = entry
            else:
                result.not_used.append({**entry, "reason": "a newer result of the same test was used"})

        for code, entry in newest.items():
            rule = self.labs[code]
            value = _number(entry["value"])
            if value is None:
                result.not_used.append({**entry, "reason": "the value is not a number"})
                continue
            converted, problem = self._convert(code, value, entry["unit"])
            if problem:
                result.not_used.append({**entry, "reason": problem})
                continue
            b = _bin_for(converted, rule["bins"])
            if b is None or not b["factors"]:
                result.not_used.append({**entry, "reason": "this value does not change any disease's likelihood"})
                continue
            record(rule["group"], b["factors"])
            result.used.append({**entry, "kind": "lab", "finding": b["finding"], "factors": b["factors"],
                                "basis": rule["basis"], "sources": rule["sources"]})

        # ---- vital signs
        vitals = vitals or {}
        vital_days = _number(vitals.get("daysAgo"))
        vitals_fresh = vital_days is None or vital_days <= self.rules["maxVitalAgeDays"]
        for rule in self.vitals:
            value = _number(vitals.get(rule["field"]))
            if value is None:
                continue
            entry = {"code": rule["code"], "name": rule["name"], "value": value, "unit": rule["unit"], "daysAgo": vitals.get("daysAgo")}
            if not vitals_fresh:
                result.not_used.append({**entry, "reason": f"recorded more than {self.rules['maxVitalAgeDays']} days ago"})
                continue
            b = _bin_for(value, rule["bins"])
            if b is None or not b["factors"]:
                result.not_used.append({**entry, "reason": "this value does not change any disease's likelihood"})
                continue
            record(rule["group"], b["factors"])
            result.used.append({**entry, "kind": "vital", "finding": b["finding"], "factors": b["factors"],
                                "basis": rule["basis"], "sources": rule["sources"]})

        temperature, heart_rate = _number(vitals.get("temperatureC")), _number(vitals.get("heartRate"))
        if vitals_fresh and temperature is not None and heart_rate is not None:
            for rule in self.rules["combined"]:
                if rule["code"] == "REL_BRADY" and temperature >= 39 and heart_rate <= 90:
                    record(rule["group"], rule["factors"])
                    result.used.append({"code": rule["code"], "name": rule["name"], "value": f"{temperature:g} C, {heart_rate:g}/min",
                                        "unit": None, "kind": "vital", "finding": rule["finding"], "factors": rule["factors"],
                                        "basis": rule["basis"], "sources": rule["sources"]})

        for factors in group_factors.values():
            for disease, factor in factors.items():
                result.factors[disease] *= factor
        lo, hi = 1 / self.max_factor, self.max_factor
        result.factors = {d: float(min(hi, max(lo, f))) for d, f in result.factors.items()}
        for item in result.used:
            item["effects"] = [{"disease": d, "label": DISEASE_LABELS[d], "factor": f} for d, f in item.pop("factors").items()]
        return result

    @staticmethod
    def apply(probabilities: np.ndarray, factors: dict[str, float]) -> np.ndarray:
        weights = np.array([factors.get(d, 1.0) for d in DISEASE_IDS])
        updated = probabilities * weights
        total = updated.sum()
        return updated / total if total > 0 else probabilities
