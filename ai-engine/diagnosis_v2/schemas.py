"""The data that flows through the pipeline: the case in, the report out, and what passes between stages.

Plain dataclasses, so every stage can be tested on its own and the report serialises to JSON with to_dict().
"""
from __future__ import annotations

from dataclasses import asdict, dataclass, field
from enum import Enum


class Status(str, Enum):
    CONFIDENT = "confident"                    # a clear leading diagnosis
    UNCERTAIN = "uncertain"                    # no disease is strong enough: ask more or review
    INSUFFICIENT = "insufficient_symptoms"     # too little information to score


# ---------------------------------------------------------------- input

@dataclass
class LabResult:
    code: str | None
    name: str | None
    value: float | str | None
    unit: str | None = None
    days_ago: float | None = None


@dataclass
class CaseInput:
    """Everything the doctor gives, plus context the app adds. Identifiers never enter the pipeline."""
    symptoms: list[str]                                   # free text items, English or Roman Urdu
    age: float | None = None
    sex: str | None = None                                # "male" | "female" | None
    vitals: dict | None = None                            # temperatureC, heartRate, respiratoryRate, spo2, systolicBp, daysAgo
    labs: list[LabResult] = field(default_factory=list)
    days_of_illness: float | None = None
    danger_signs: list[str] = field(default_factory=list)
    answers: dict[str, bool] = field(default_factory=dict)  # follow-up answers: finding id -> present?
    month: int | None = None                              # 1-12, for seasonal patterns
    region: str | None = None
    outbreak: dict[str, float] = field(default_factory=dict)  # local outbreak factor per disease (backend radar)
    outbreak_city: str | None = None                      # the city those factors are for


# ---------------------------------------------------------------- between stages

@dataclass
class Finding:
    id: str
    label: str
    present: bool
    source: str            # "text" | "vitals" | "answer" | "llm"
    evidence: str | None = None   # the words or value it came from


@dataclass
class Findings:
    items: list[Finding] = field(default_factory=list)
    unrecognised: list[str] = field(default_factory=list)

    @property
    def present(self) -> set[str]:
        return {f.id for f in self.items if f.present}

    @property
    def absent(self) -> set[str]:
        return {f.id for f in self.items if not f.present} - self.present


@dataclass
class ModelOutput:
    """One disease model's calibrated probabilities over the diseases it covers."""
    model: str
    probabilities: dict[str, float]


@dataclass
class EvidenceOutput:
    """Multiplicative factors per disease (likelihood ratios, priors) and the audit of what was used."""
    source: str                      # "context" | "labs_vitals"
    factors: dict[str, float]
    used: list[dict] = field(default_factory=list)
    not_used: list[dict] = field(default_factory=list)


@dataclass
class AnswerSet:
    diseases: list[str]
    coverage: float                  # target coverage, e.g. 0.90
    method: str


@dataclass
class Question:
    target: str                      # finding id or test code
    kind: str                        # "symptom" | "test"
    text: str
    expected_gain: float             # expected reduction in entropy (bits)
    cost: float = 0.0


@dataclass
class Review:
    backend: str
    text: str
    citations: list[dict] = field(default_factory=list)
    dont_miss: list[dict] = field(default_factory=list)
    verified: bool = False
    details: dict = field(default_factory=dict)   # structured review: per-disease for/against, tests, what was dropped


# ---------------------------------------------------------------- output

@dataclass
class DiseaseResult:
    disease: str
    label: str
    probability: float
    model_probabilities: dict[str, float] = field(default_factory=dict)   # each model's view, for agreement
    factors: dict[str, float] = field(default_factory=dict)               # evidence factor by source


@dataclass
class DiagnosisReport:
    status: Status
    diseases: list[DiseaseResult]                 # ranked, highest first
    findings: Findings
    model_outputs: list[ModelOutput] = field(default_factory=list)
    evidence: list[EvidenceOutput] = field(default_factory=list)
    agreement: float | None = None                # share of models whose top disease matches the final top disease
    answer_set: AnswerSet | None = None
    next_question: Question | None = None
    review: Review | None = None
    message: str | None = None
    version: str | None = None

    @property
    def top(self) -> DiseaseResult | None:
        return self.diseases[0] if self.diseases else None

    def to_dict(self) -> dict:
        data = asdict(self)
        data["status"] = self.status.value
        data["findings"]["present"] = sorted(self.findings.present)
        data["findings"]["absent"] = sorted(self.findings.absent)
        return data
