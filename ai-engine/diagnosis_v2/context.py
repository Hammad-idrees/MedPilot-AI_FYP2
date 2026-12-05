"""Phase 3a: context priors. Age, sex and season change how likely each disease is before the symptoms are read.

Bayes in odds form: the symptom model's probabilities are multiplied by a factor per disease and renormalised. A factor
compares how common the context is in the disease with how common it is across all diseases:

    factor(d) = P(age band | d) / mean over diseases of P(age band | d)      (same for sex)

Age and sex factors are LEARNED from the training cases that have them (DDXPlus patients and the synthetic patients of
the Kaggle-only diseases), with add-one smoothing and limits [0.1, 10]. Their strength (an exponent) is chosen on the
DDXPlus validation cases, the ones with age and sex. Assumes symptoms and age/sex are independent given the disease.

Season factors are KNOWLEDGE, not learned (no data has the month): Pakistan's seasonal patterns from surveillance
reports, kept moderate (at most x2.5). They are not validated on data and not reviewed by a clinician.
"""
from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
import pandas as pd

from .data.diseases import DISEASE_IDS
from .schemas import CaseInput, EvidenceOutput

AGE_BANDS = [(0, 5, "0-4"), (5, 15, "5-14"), (15, 30, "15-29"), (30, 45, "30-44"), (45, 60, "45-59"), (60, 200, "60+")]
FACTOR_LIMITS = (0.1, 10.0)


def age_band(age: float | None) -> str | None:
    if age is None or (isinstance(age, float) and np.isnan(age)):
        return None
    for low, high, name in AGE_BANDS:
        if low <= age < high:
            return name
    return None


def normalise_sex(sex: str | None) -> str | None:
    s = str(sex or "").strip().lower()
    return "F" if s in {"f", "female", "woman"} else "M" if s in {"m", "male", "man"} else None


# ---------------------------------------------------------------- season (Pakistan)

def _months(peak: list[int], peak_factor: float, low: list[int] = (), low_factor: float = 1.0,
            shoulder: list[int] = (), shoulder_factor: float = 1.0) -> dict[int, float]:
    table = {m: 1.0 for m in range(1, 13)}
    table.update({m: shoulder_factor for m in shoulder})
    table.update({m: low_factor for m in low})
    table.update({m: peak_factor for m in peak})
    return table


SEASON: dict[str, dict] = {
    "dengue": {"months": _months([8, 9, 10, 11], 2.5, low=[1, 2, 3, 4, 5], low_factor=0.3, shoulder=[6, 7, 12], shoulder_factor=0.8),
               "source": "NIH Pakistan dengue advisories: transmission after the monsoon, peak September-November"},
    "malaria": {"months": _months([7, 8, 9, 10, 11], 1.8, low=[12, 1, 2, 3], low_factor=0.5),
                "source": "WHO World Malaria Report, Pakistan profile; Directorate of Malaria Control: season July-November"},
    "typhoid": {"months": _months([5, 6, 7, 8, 9], 1.4, low=[12, 1, 2], low_factor=0.7),
                "source": "Surveillance for Enteric Fever in Asia Project (SEAP), Pakistan sites: more cases in hot, rainy months"},
    "gastroenteritis": {"months": _months([5, 6, 7, 8, 9], 1.4, low=[12, 1, 2], low_factor=0.8),
                        "source": "WHO diarrhoeal disease; bacterial diarrhoea peaks in summer and monsoon in South Asia"},
    "influenza": {"months": _months([12, 1, 2], 2.0, low=[5, 6, 7, 8, 9], low_factor=0.4, shoulder=[11, 3], shoulder_factor=1.3),
                  "source": "NIH Pakistan influenza surveillance: winter peak December-February"},
    "common_cold": {"months": _months([11, 12, 1, 2], 1.3, low=[6, 7, 8], low_factor=0.8),
                    "source": "respiratory viruses peak in the cold months"},
    "pneumonia": {"months": _months([12, 1, 2], 1.3, low=[6, 7, 8], low_factor=0.8),
                  "source": "winter rise of respiratory infections"},
    "allergy": {"months": _months([3, 4], 2.0, shoulder=[9, 10], shoulder_factor=1.3),
                "source": "Pakistan Meteorological Department pollen counts (Islamabad): paper-mulberry pollen peak March-April"},
    "asthma": {"months": _months([3, 4], 1.3, shoulder=[10, 11], shoulder_factor=1.2),
               "source": "spring pollen and autumn smog worsen asthma"},
    "copd": {"months": _months([11, 12, 1], 1.3), "source": "winter and smog season exacerbations"},
    "chickenpox": {"months": _months([2, 3, 4, 5], 1.5, low=[8, 9, 10], low_factor=0.6),
                   "source": "WHO varicella position paper (2014): late winter and spring peak in temperate and subtropical climates"},
}


# ---------------------------------------------------------------- learned age/sex factors

def _ratio_table(frame: pd.DataFrame, column: str, values: list[str]) -> dict[str, dict[str, float]]:
    counts = frame.groupby(["label", column]).size().unstack(fill_value=0).reindex(index=DISEASE_IDS, columns=values,
                                                                                 fill_value=0)
    p = (counts + 1).div((counts + 1).sum(axis=1), axis=0)  # P(value | disease), add-one smoothing
    ratio = (p / p.mean(axis=0)).clip(*FACTOR_LIMITS)
    return {d: {v: round(float(ratio.loc[d, v]), 4) for v in values} for d in DISEASE_IDS}


def learn_factors(train: pd.DataFrame) -> dict:
    known = train[train["age"].notna() & train["sex"].notna()].copy()
    known["age_band"] = known["age"].astype(float).map(age_band)
    known["sex1"] = known["sex"].map(normalise_sex)
    missing = sorted(set(DISEASE_IDS) - set(known["label"]))
    if missing:
        raise ValueError(f"no training cases with age and sex for {missing}")
    return {"age": _ratio_table(known, "age_band", [b[2] for b in AGE_BANDS]),
            "sex": _ratio_table(known.dropna(subset=["sex1"]), "sex1", ["F", "M"]),
            "cases_used": int(len(known))}


@dataclass
class ContextPrior:
    """Pipeline evidence source: age, sex and month -> one factor per disease."""

    age: dict[str, dict[str, float]]
    sex: dict[str, dict[str, float]]
    strength: float = 1.0
    season: dict[str, dict] = field(default_factory=lambda: SEASON)
    name: str = "context"

    def factors(self, age: float | None, sex: str | None, month: int | None) -> tuple[dict[str, float], list[dict], list[dict]]:
        band, s = age_band(age), normalise_sex(sex)
        factors = {d: 1.0 for d in DISEASE_IDS}
        used, not_used = [], []
        if band:
            for d in DISEASE_IDS:
                factors[d] *= self.age[d][band] ** self.strength
            used.append({"item": "age", "value": band})
        else:
            not_used.append({"item": "age", "reason": "not given"})
        if s:
            for d in DISEASE_IDS:
                factors[d] *= self.sex[d][s] ** self.strength
            used.append({"item": "sex", "value": s})
        else:
            not_used.append({"item": "sex", "reason": "not given"})
        if month and 1 <= int(month) <= 12:
            for d, entry in self.season.items():
                factors[d] *= entry["months"][int(month)]
            used.append({"item": "month", "value": int(month)})
        else:
            not_used.append({"item": "month", "reason": "not given"})
        return factors, used, not_used

    def evaluate(self, case: CaseInput) -> EvidenceOutput:
        factors, used, not_used = self.factors(case.age, case.sex, case.month)
        return EvidenceOutput(source=self.name, factors={d: f for d, f in factors.items() if f != 1.0},
                              used=used, not_used=not_used)

    def matrix(self, ages, sexes) -> np.ndarray:
        """Age/sex factors for many cases at once (columns follow DISEASE_IDS); used for fitting the strength."""
        out = np.ones((len(ages), len(DISEASE_IDS)))
        for i, (age, sex) in enumerate(zip(ages, sexes)):
            f, _, _ = self.factors(None if pd.isna(age) else float(age), None if pd.isna(sex) else sex, None)
            out[i] = [f[d] for d in DISEASE_IDS]
        return out

    def save(self, path: Path) -> None:
        data = {"age": self.age, "sex": self.sex, "strength": self.strength,
                "season": {d: {"months": {str(m): f for m, f in e["months"].items()}, "source": e["source"]}
                           for d, e in self.season.items()}}
        path.write_text(json.dumps(data, indent=1), encoding="utf-8")

    @classmethod
    def load(cls, path: Path) -> "ContextPrior":
        data = json.loads(Path(path).read_text(encoding="utf-8"))
        season = {d: {"months": {int(m): f for m, f in e["months"].items()}, "source": e["source"]}
                  for d, e in data["season"].items()}
        return cls(age=data["age"], sex=data["sex"], strength=data["strength"], season=season)
