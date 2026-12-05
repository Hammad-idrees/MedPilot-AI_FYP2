"""The v1 diagnosis model as v2 pipeline stages.

With these adapters the v2 pipeline reproduces v1 exactly (checked in tests), which gives every later phase a
measured starting point: a new stage is kept only if it beats this baseline.
"""
from __future__ import annotations

from pathlib import Path

import joblib

from diagnosis_engine.evidence import EvidenceModel
from diagnosis_engine.matcher import SymptomMatcher
from diagnosis_engine.modeling import expand, to_matrix
from diagnosis_engine.predict import MODEL_DIR, distinct_count, symptoms_from_vitals
from diagnosis_engine.vocabulary import DISEASE_IDS, DISEASE_LABELS, SYMPTOM_LABELS

from ..pipeline import DiagnosisPipeline
from ..schemas import AnswerSet, CaseInput, EvidenceOutput, Finding, Findings, ModelOutput


def _lab_dicts(case: CaseInput) -> list[dict]:
    return [{"code": lab.code, "name": lab.name, "value": lab.value, "unit": lab.unit, "daysAgo": lab.days_ago}
            for lab in case.labs]


class V1FindingExtractor:
    """The v1 symptom matcher (English and Roman Urdu, negation, typos) plus vitals and follow-up answers."""

    def __init__(self, matcher: SymptomMatcher | None = None, labels: dict[str, str] | None = None) -> None:
        self.matcher = matcher or SymptomMatcher()
        self.labels = labels or SYMPTOM_LABELS

    def extract(self, case: CaseInput) -> Findings:
        matched = self.matcher.match_items(case.symptoms)
        from_vitals = [v for v in symptoms_from_vitals(case.vitals) if v["symptom"] not in matched.negated]
        labels = self.labels
        answered_yes = {s for s, present in case.answers.items() if present and s in labels}
        answered_no = {s for s, present in case.answers.items() if not present and s in labels}

        present = expand(matched.present | {v["symptom"] for v in from_vitals} | answered_yes)
        vitals_source = {v["symptom"]: v["from"] for v in from_vitals}
        items = [
            Finding(id=s, label=labels[s], present=True,
                    source="answer" if s in answered_yes else "vitals" if s in vitals_source else "text",
                    evidence=vitals_source.get(s))
            for s in sorted(present, key=labels.get)
        ]
        absent = (matched.negated | answered_no) - present
        items += [Finding(id=s, label=labels[s], present=False, source="answer" if s in answered_no else "text")
                  for s in sorted(absent, key=labels.get)]
        return Findings(items=items, unrecognised=list(matched.unrecognised))

    @staticmethod
    def distinct_count(findings: Findings) -> int:
        return distinct_count(findings.present)


class V1SymptomModel:
    """The trained v1 classifier (XGBoost, calibrated and tempered). Uses present findings only, as v1 does."""

    name = "xgboost_v1"

    def __init__(self, artifact: dict) -> None:
        self.artifact = artifact
        self.diseases = list(DISEASE_IDS)

    def predict(self, findings: Findings) -> ModelOutput:
        p = self.artifact["model"].predict_proba(to_matrix([findings.present]))[0]
        return ModelOutput(model=self.name, probabilities={d: float(p[i]) for i, d in enumerate(DISEASE_IDS)})


class V1LabVitalEvidence:
    """Lab and vital-sign likelihood ratios (v1 evidence.py); every result is reported as used or not used."""

    name = "labs_vitals"

    def __init__(self, model: EvidenceModel | None = None) -> None:
        self.model = model or EvidenceModel()

    def evaluate(self, case: CaseInput) -> EvidenceOutput:
        result = self.model.evaluate(_lab_dicts(case), case.vitals)
        data = result.as_dict()
        return EvidenceOutput(source=self.name, factors=dict(result.factors), used=data["used"], not_used=data["notUsed"])


class V1Threshold:
    """v1 abstention: uncertain when the top probability is below the threshold chosen at training. No answer set
    yet (conformal sets come in Phase 3)."""

    def __init__(self, threshold: float) -> None:
        self.threshold = threshold

    def answer_set(self, probabilities: dict[str, float]) -> AnswerSet | None:
        return None

    def abstain(self, probabilities: dict[str, float]) -> bool:
        return max(probabilities.values()) < self.threshold


def build_v1_pipeline(model_dir: Path = MODEL_DIR) -> DiagnosisPipeline:
    artifact = joblib.load(Path(model_dir) / "diagnosis.joblib")
    return DiagnosisPipeline(
        extractor=V1FindingExtractor(),
        models=[V1SymptomModel(artifact)],
        labels=dict(DISEASE_LABELS),
        evidence_sources=[V1LabVitalEvidence()],
        uncertainty=V1Threshold(float(artifact["abstention_threshold"])),
        version=f"v2-pipeline/{artifact['version']}",
    )
