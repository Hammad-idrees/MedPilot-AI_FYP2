"""Don't-miss diseases from our own data (Phase 7): serious diseases that fit the patient and must be ruled out.

The plan named PrimeKG (a large knowledge graph) for this. For our 30 diseases our own symptom table P(s|d) is
better grounded (learned from DDXPlus and real cases, used and validated in Phases 4-5) and fully explainable, so
it is used instead; PrimeKG can be added later as an extra source.

A disease is flagged when it is serious (emergency or urgent), it is not the top diagnosis, and either
  * the model still gives it a real probability (>= MIN_PROBABILITY), or
  * most of the patient's findings are typical of it (P(s|d) >= TYPICAL for at least FIT_SHARE of them).
Each flag says which findings fit, and which question would best rule it in or out: the unasked symptom that is
common in this disease and uncommon in the top diagnosis.
"""
from __future__ import annotations

import numpy as np

from .data.diseases import DISEASE_LABELS, URGENCY
from .data.vocabulary import SYMPTOM_LABELS
from .questioning import SymptomTable
from .schemas import DiagnosisReport

SERIOUS = ("emergency", "urgent")
MIN_PROBABILITY = 0.02
TYPICAL = 0.30
FIT_SHARE = 0.5
MAX_ITEMS = 3


class DontMissFinder:
    def __init__(self, table: SymptomTable, urgency: dict[str, str] | None = None) -> None:
        self.table = table
        self.urgency = urgency or URGENCY
        self._row = {d: i for i, d in enumerate(table.diseases)}
        self._col = {s: i for i, s in enumerate(table.symptoms)}

    def find(self, report: DiagnosisReport, max_items: int = MAX_ITEMS) -> list[dict]:
        if not report.diseases:
            return []
        top = report.diseases[0].disease
        probability = {d.disease: d.probability for d in report.diseases}
        present = [s for s in sorted(report.findings.present) if s in self._col]
        known = report.findings.present | report.findings.absent
        flagged = []
        for d, row in self._row.items():
            if d == top or self.urgency.get(d) not in SERIOUS:
                continue
            freq = self.table.freq[row]
            typical = [s for s in present if freq[self._col[s]] >= TYPICAL]
            fit = len(typical) / len(present) if present else 0.0
            p = probability.get(d, 0.0)
            if p < MIN_PROBABILITY and not (typical and fit >= FIT_SHARE):
                continue
            flagged.append({"id": d, "label": DISEASE_LABELS.get(d, d), "urgency": self.urgency[d],
                            "probability": round(p, 4), "fits": [SYMPTOM_LABELS.get(s, s) for s in typical],
                            "fit_share": round(fit, 2), "ask_about": self._rule_out_question(d, top, known),
                            "source": "data"})
        flagged.sort(key=lambda f: (f["urgency"] != "emergency", -f["probability"], -f["fit_share"]))
        return flagged[:max_items]

    def _rule_out_question(self, disease: str, top: str, known: set[str]) -> dict | None:
        """The unasked symptom that best separates this disease from the top one."""
        d, t = self.table.freq[self._row[disease]], self.table.freq[self._row[top]] if top in self._row else None
        best, best_score = None, 0.0
        for s, col in self._col.items():
            if s in known:
                continue
            score = d[col] * (1 - (t[col] if t is not None else 0.0))
            if score > best_score:
                best, best_score = s, score
        if best is None or best_score < 0.1:
            return None
        return {"id": best, "label": SYMPTOM_LABELS.get(best, best), "frequency_in_disease": round(float(d[self._col[best]]), 2)}


def frequencies_for(table: SymptomTable, disease: str, top_n: int = 6) -> list[tuple[str, float]]:
    """The most typical symptoms of a disease (for prompts and search queries)."""
    if disease not in table.diseases:
        return []
    row = table.freq[table.diseases.index(disease)]
    order = np.argsort(-row)[:top_n]
    return [(table.symptoms[i], float(row[i])) for i in order if row[i] > 0]
