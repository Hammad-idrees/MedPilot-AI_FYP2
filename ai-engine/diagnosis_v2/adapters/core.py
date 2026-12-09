"""The Phase 2 core model as v2 pipeline stages: the v2 vocabulary (78 symptoms) and the 30-disease XGBoost.

Labs and vitals still use v1's likelihood ratios (they cover the v1 diseases they were learned for). Phase 3 adds the
age/sex/season priors (context.json) and the conformal answer sets (conformal.json), and Phase 4 the
next-best question (symptom_table.json), when they have been fitted.
"""
from __future__ import annotations

import json
from pathlib import Path

import joblib

from ..data.diseases import DISEASE_LABELS
from ..data.kaggle import v2_matcher
from ..data.vocabulary import SYMPTOM_LABELS
from ..models.core import CoreModel, to_matrix
from ..models.train_core import MODEL_DIR
from ..pipeline import DiagnosisPipeline
from ..schemas import Findings, ModelOutput
from .v1 import V1FindingExtractor, V1LabVitalEvidence, V1Threshold


class V2FindingExtractor(V1FindingExtractor):
    """v1's extraction steps (text, vitals, follow-up answers, negation) with the v2 vocabulary."""

    def __init__(self) -> None:
        super().__init__(matcher=v2_matcher(), labels=SYMPTOM_LABELS)


class CoreXGBModel:
    name = "xgboost_core"

    def __init__(self, core: CoreModel) -> None:
        self.core = core
        self.diseases = list(core.labels)

    def predict(self, findings: Findings) -> ModelOutput:
        return ModelOutput(model=self.name, probabilities=self.core.predict_sets([findings.present])[0])


class KnowledgeDiseaseModel:
    """Naive Bayes over the symptom table: reads present AND absent findings (negations, "no" answers)."""

    name = "knowledge"

    def __init__(self, model) -> None:
        self.model = model
        self.diseases = list(model.table.diseases)

    def predict(self, findings: Findings) -> ModelOutput:
        p = self.model.predict_proba(to_matrix([findings.present]), to_matrix([findings.absent]))[0]
        return ModelOutput(model=self.name, probabilities={d: float(x) for d, x in zip(self.diseases, p)})


class LogisticDiseaseModel:
    name = "logistic"

    def __init__(self, model, labels: list[str]) -> None:
        self.model, self.diseases = model, list(labels)

    def predict(self, findings: Findings) -> ModelOutput:
        p = self.model.predict_proba(to_matrix([findings.present]))[0]
        return ModelOutput(model=self.name, probabilities={d: float(x) for d, x in zip(self.diseases, p)})


class TabPFNDiseaseModel:
    """Research mode: TabPFN-3 on Modal (see models/tabpfn_remote.py). Raises TabPFNUnavailable when it cannot answer."""

    name = "tabpfn"

    def __init__(self, member, labels: list[str]) -> None:
        self.member, self.diseases = member, list(labels)

    def prefetch(self, symptom_sets: list[set[str]]) -> None:
        self.member.prefetch(to_matrix(symptom_sets))

    def predict(self, findings: Findings) -> ModelOutput:
        p = self.member.predict_proba(to_matrix([findings.present]))[0]
        return ModelOutput(model=self.name, probabilities={d: float(x) for d, x in zip(self.diseases, p)})


def attach_llm(pipeline: DiagnosisPipeline, backend=None, evidence: bool = True, model_dir: Path = MODEL_DIR,
               finder=None, nli=None, mode: str | None = None) -> DiagnosisPipeline:
    """Phase 6-7: MedGemma as the extraction fallback and the reviewer (size from MEDGEMMA_MODEL, default 4b).

    With evidence (Phase 7, default) the review is grounded in StatPearls: reviewer -> sceptic -> (judge for 27B)
    -> every sentence verified against its source. Without it, the Phase 6 review (ids checked, no sources).
    Probabilities are unchanged: the extractor only adds findings when the matcher found too little, and the
    reviewer runs on demand (pipeline.review) after the report is made.
    """
    from ..llm.extractor import LLMFallbackExtractor
    from ..llm.modal_medgemma import ModalMedGemma
    from ..llm.reviewer import LLMReviewer

    backend = backend or ModalMedGemma()
    pipeline.extractor = LLMFallbackExtractor(pipeline.extractor, backend)
    if not evidence:
        pipeline.reviewer = LLMReviewer(backend)
        return pipeline

    from ..dont_miss import DontMissFinder
    from ..llm.evidence import EvidenceFinder
    from ..llm.evidence_review import EvidenceReviewer
    from ..questioning import SymptomTable

    if finder is None:
        from rag.corrective import CorrectiveRetriever
        from rag.retriever import Retriever

        finder = EvidenceFinder(CorrectiveRetriever(Retriever()))  # library and models load on first review
    if nli is None:
        from rag.verify import NLIModel

        nli = NLIModel()
    table_path = Path(model_dir) / "symptom_table.json"
    dont_miss = DontMissFinder(SymptomTable.load(table_path)) if table_path.exists() else None
    pipeline.reviewer = EvidenceReviewer(backend, finder, nli, dont_miss=dont_miss, mode=mode)
    return pipeline


def tabpfn_available(model_dir: Path = MODEL_DIR) -> bool:
    """Research mode is possible once its weights and answer sets are fitted (training/fit_diagnosis_v2_tabpfn.py)."""
    return all((Path(model_dir) / f).exists() for f in ("tabpfn_ensemble.json", "conformal_tabpfn.json", "ensemble.joblib"))


def build_core_pipeline(model_dir: Path = MODEL_DIR, tabpfn: bool = False, tabpfn_remote=None) -> DiagnosisPipeline:
    """The Diagnosis 2.0 pipeline. With tabpfn=True (research mode) TabPFN-3 joins XGBoost and logistic regression,
    with the weights and conformal answer sets fitted for that ensemble; follow-up answers keep the normal weights."""
    from ..context import ContextPrior
    from ..models.train_phase3 import load_sets

    model_dir = Path(model_dir)
    core: CoreModel = joblib.load(model_dir / "core.joblib")
    evidence = [V1LabVitalEvidence()]
    if (model_dir / "context.json").exists():
        evidence.insert(0, ContextPrior.load(model_dir / "context.json"))
    from ..outbreak import OutbreakPrior

    evidence.append(OutbreakPrior())  # local outbreak factors from the backend's radar; no-op when none are sent
    uncertainty = load_sets(model_dir) if (model_dir / "conformal.json").exists() else V1Threshold(core.threshold)
    if tabpfn:
        uncertainty = load_sets(model_dir, "conformal_tabpfn.json")
    questioner = None
    if (model_dir / "symptom_table.json").exists():  # Phase 4
        from ..questioning import AbsentFindings, InfoGainQuestioner, SymptomTable

        table = SymptomTable.load(model_dir / "symptom_table.json")
        questioner = InfoGainQuestioner(table)
        strength = json.loads((model_dir / "questioning.json").read_text(encoding="utf-8"))["absent_strength"]
        if strength > 0:  # 0 when validation showed that "no" answers do not help (see phase4_report.json)
            evidence.append(AbsentFindings(table, strength))
    models, weights, answer_weights, version = [CoreXGBModel(core)], {}, None, core.version
    if (model_dir / "ensemble.joblib").exists():  # Phase 5: XGBoost + knowledge model + logistic regression
        ens = joblib.load(model_dir / "ensemble.joblib")
        models = [CoreXGBModel(core), KnowledgeDiseaseModel(ens.members["knowledge"]),
                  LogisticDiseaseModel(ens.members["logistic"], ens.labels)]
        weights, version = dict(ens.weights), ens.version
        if (model_dir / "questioning.json").exists():
            answer_weights = json.loads((model_dir / "questioning.json").read_text(encoding="utf-8")).get("answer_weights")
        if tabpfn:
            from ..models.tabpfn_remote import RemoteTabPFN, TabPFNMember

            cfg = json.loads((model_dir / "tabpfn_ensemble.json").read_text(encoding="utf-8"))
            member = TabPFNMember(tabpfn_remote or RemoteTabPFN(), cfg["temperature"], len(ens.labels))
            models.append(TabPFNDiseaseModel(member, ens.labels))
            weights, version = dict(cfg["weights"]), f"{ens.version}+tabpfn3"
            if answer_weights:  # answered cases use the validated question weights; TabPFN must count 0, not the default 1
                answer_weights = {**answer_weights, "tabpfn": 0.0}
    return DiagnosisPipeline(
        extractor=V2FindingExtractor(),
        models=models,
        weights=weights,
        answer_weights=answer_weights,
        labels=dict(DISEASE_LABELS),
        evidence_sources=evidence,
        uncertainty=uncertainty,
        questioner=questioner,
        version=version,
    )
