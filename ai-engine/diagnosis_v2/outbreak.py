"""Local outbreak prior: what is spreading in the patient's city right now changes how likely each disease is.

The backend's disease radar (backend/services/outbreak/) gathers the signals once a day: WHO outbreak alerts, NIH
Pakistan's weekly surveillance report and local news (read by Claude with web search, every claim checked against
its source), the weather (rain and heat drive dengue and malaria) and MedPilot's own recent diagnoses. It sends one
factor per disease with the case; this stage applies them like the season factors (Bayes in odds form).

Safeguards here, whatever the backend sends:
  - only communicable diseases can be raised (an outbreak cannot make a heart attack more likely);
  - factors are limited to [1, MAX_FACTOR]: an outbreak only raises a disease, and never by more than x2.5, so the
    symptoms still decide;
  - unknown disease ids are ignored.
The factors are expert-set, not learned from data (no outbreak-labelled cases exist), like the season factors.
"""
from __future__ import annotations

from dataclasses import dataclass

from .schemas import CaseInput, EvidenceOutput

MAX_FACTOR = 2.5
OUTBREAK_DISEASES = frozenset({
    "dengue", "malaria", "typhoid", "tuberculosis", "pneumonia", "viral_hepatitis", "gastroenteritis",
    "common_cold", "chickenpox", "influenza", "whooping_cough", "pharyngitis", "bronchitis",
})


def clean_factors(raw: dict | None) -> dict[str, float]:
    """The factors that may be applied: outbreak diseases only, each limited to [1, MAX_FACTOR]."""
    out: dict[str, float] = {}
    for disease, value in (raw or {}).items():
        if disease not in OUTBREAK_DISEASES:
            continue
        try:
            factor = float(value)
        except (TypeError, ValueError):
            continue
        if factor != factor:  # NaN
            continue
        factor = min(MAX_FACTOR, max(1.0, factor))
        if factor > 1.0:
            out[disease] = round(factor, 3)
    return out


@dataclass
class OutbreakPrior:
    """Pipeline evidence source: the radar's factors for the patient's city (no-op when none are sent)."""

    name: str = "outbreak"

    def evaluate(self, case: CaseInput) -> EvidenceOutput:
        factors = clean_factors(case.outbreak)
        if not factors:
            reason = "no active outbreak signal" if case.outbreak_city else "no city or outbreak data given"
            return EvidenceOutput(source=self.name, factors={}, not_used=[{"item": "outbreak", "reason": reason}])
        used = [{"item": "outbreak", "value": case.outbreak_city or "", "disease": d, "factor": f}
                for d, f in sorted(factors.items(), key=lambda x: -x[1])]
        return EvidenceOutput(source=self.name, factors=factors, used=used)
