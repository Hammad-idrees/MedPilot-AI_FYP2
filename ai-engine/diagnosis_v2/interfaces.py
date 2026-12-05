"""The contract of each pipeline stage. A phase adds a component by implementing one of these.

    FindingExtractor   ① free text, vitals and answers -> findings          (v1 matcher; MedGemma in Phase 6)
    DiseaseModel       ② findings -> calibrated probabilities              (XGBoost; Bayesian + TabPFN in Phase 5)
    EvidenceSource     ③ case -> factors per disease                       (labs/vitals now; age/sex/season in Phase 3)
    UncertaintyModel   ④ probabilities -> answer set, abstain or not       (v1 threshold; conformal in Phase 3)
    Questioner         ⑤ case + probabilities -> next-best question        (Phase 4)
    Reviewer           ⑥ report -> evidence-grounded review                (Phase 7)
"""
from __future__ import annotations

from typing import Protocol, runtime_checkable

from .schemas import AnswerSet, CaseInput, DiagnosisReport, EvidenceOutput, Findings, ModelOutput, Question, Review


@runtime_checkable
class FindingExtractor(Protocol):
    def extract(self, case: CaseInput) -> Findings: ...


@runtime_checkable
class DiseaseModel(Protocol):
    name: str
    diseases: list[str]

    def predict(self, findings: Findings) -> ModelOutput: ...


@runtime_checkable
class EvidenceSource(Protocol):
    name: str

    def evaluate(self, case: CaseInput) -> EvidenceOutput: ...


@runtime_checkable
class UncertaintyModel(Protocol):
    def answer_set(self, probabilities: dict[str, float]) -> AnswerSet | None: ...

    def abstain(self, probabilities: dict[str, float]) -> bool: ...


@runtime_checkable
class Questioner(Protocol):
    def next_question(self, case: CaseInput, findings: Findings, probabilities: dict[str, float]) -> Question | None: ...


@runtime_checkable
class Reviewer(Protocol):
    def review(self, case: CaseInput, report: DiagnosisReport) -> Review: ...
