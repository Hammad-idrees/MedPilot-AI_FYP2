"""The Diagnosis 2.0 pipeline: runs the stages in order and assembles the report.

    ① extract findings → ② disease models → ensemble → ③ evidence factors (Bayes, odds form)
    → ④ answer set / abstain → ⑤ next-best question            (⑥ review is a separate, on-demand call)

Probabilities are only ever produced by the disease models and changed by evidence factors; the reviewer reads
the report but cannot alter it.
"""
from __future__ import annotations

from dataclasses import dataclass, field

from .interfaces import DiseaseModel, EvidenceSource, FindingExtractor, Questioner, Reviewer, UncertaintyModel
from .schemas import CaseInput, DiagnosisReport, DiseaseResult, EvidenceOutput, ModelOutput, Review, Status

MIN_FINDINGS = 2


def normalise(probabilities: dict[str, float]) -> dict[str, float]:
    total = sum(probabilities.values())
    if total <= 0:
        raise ValueError("probabilities sum to zero")
    return {d: p / total for d, p in probabilities.items()}


def ensemble(outputs: list[ModelOutput], weights: dict[str, float]) -> dict[str, float]:
    """Weighted average of the models' calibrated probabilities (a disease a model does not cover counts as 0)."""
    if not outputs:
        raise ValueError("no model outputs to combine")
    diseases = sorted({d for o in outputs for d in o.probabilities})
    total_weight = sum(weights.get(o.model, 1.0) for o in outputs)
    combined = {d: sum(weights.get(o.model, 1.0) * o.probabilities.get(d, 0.0) for o in outputs) / total_weight
                for d in diseases}
    return normalise(combined)


def apply_evidence(probabilities: dict[str, float], evidence: list[EvidenceOutput]) -> dict[str, float]:
    """Bayes' rule in odds form: multiply each disease by its factors, then renormalise."""
    updated = dict(probabilities)
    for item in evidence:
        for disease, factor in item.factors.items():
            if disease in updated:
                updated[disease] *= factor
    return normalise(updated) if sum(updated.values()) > 0 else probabilities


def agreement(outputs: list[ModelOutput], final_top: str) -> float | None:
    """Share of models whose own top disease is the final top disease (None with a single model)."""
    if len(outputs) < 2:
        return None
    return sum(max(o.probabilities, key=o.probabilities.get) == final_top for o in outputs) / len(outputs)


@dataclass
class DiagnosisPipeline:
    extractor: FindingExtractor
    models: list[DiseaseModel]
    labels: dict[str, str]
    weights: dict[str, float] = field(default_factory=dict)       # by model name; default equal
    answer_weights: dict[str, float] | None = None                # used once the patient has answered a question
    evidence_sources: list[EvidenceSource] = field(default_factory=list)
    uncertainty: UncertaintyModel | None = None
    questioner: Questioner | None = None
    reviewer: Reviewer | None = None
    version: str | None = None

    def _enough(self, findings) -> bool:
        count = getattr(self.extractor, "distinct_count", None)
        n = count(findings) if count else len(findings.present)
        return n >= MIN_FINDINGS

    def diagnose(self, case: CaseInput) -> DiagnosisReport:
        findings = self.extractor.extract(case)
        # a source that needs the extracted findings (e.g. the absent-findings evidence) says so with uses_findings
        evidence = [source.evaluate(case, findings) if getattr(source, "uses_findings", False) else source.evaluate(case)
                    for source in self.evidence_sources]
        if not self._enough(findings):
            return DiagnosisReport(
                status=Status.INSUFFICIENT, diseases=[], findings=findings, evidence=evidence, version=self.version,
                message=f"Fewer than {MIN_FINDINGS} findings were recognised, so no probabilities are given. "
                        "Add symptoms in plain words (for example: fever, vomiting, joint pain).")

        outputs = [model.predict(findings) for model in self.models]
        weights = self.answer_weights if (self.answer_weights and case.answers) else self.weights
        combined = ensemble(outputs, weights)
        final = apply_evidence(combined, evidence)
        ranked = sorted(final, key=final.get, reverse=True)

        diseases = [
            DiseaseResult(
                disease=d, label=self.labels.get(d, d), probability=final[d],
                model_probabilities={o.model: o.probabilities.get(d, 0.0) for o in outputs},
                factors={e.source: e.factors.get(d, 1.0) for e in evidence},
            )
            for d in ranked
        ]
        u = self.uncertainty
        by_findings = getattr(u, "uses_findings", False)  # e.g. Mondrian conformal: the set depends on how many findings
        abstained = (u.abstain(final, findings) if by_findings else u.abstain(final)) if u else False
        report = DiagnosisReport(
            status=Status.UNCERTAIN if abstained else Status.CONFIDENT,
            diseases=diseases, findings=findings, model_outputs=outputs, evidence=evidence,
            agreement=agreement(outputs, ranked[0]),
            answer_set=(u.answer_set(final, findings) if by_findings else u.answer_set(final)) if u else None,
            version=self.version,
        )
        if self.questioner and report.status is Status.UNCERTAIN:
            report.next_question = self.questioner.next_question(case, findings, final)
        return report

    def review(self, case: CaseInput, report: DiagnosisReport) -> Review | None:
        """On demand (it is slow and may call a language model); never changes the report's probabilities."""
        return self.reviewer.review(case, report) if self.reviewer else None
