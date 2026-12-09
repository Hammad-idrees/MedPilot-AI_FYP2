"""Diagnosis 2.0 as a service for the API (Phase 8).

`predict()` answers in the same shape as the v1 engine (diagnosis_engine/predict.py), so the backend and the app keep
working unchanged, and adds the Diagnosis 2.0 fields under their own keys:

    engine          "v2"
    answerSet       the 90% conformal answer set (diseases that together hold the true one 9 times in 10)
    nextQuestion    the symptom question that would narrow the diagnosis most (expected information gain)
    dontMiss        serious diseases that fit and must be ruled out (from our symptom table, no language model)
    agreement       share of the ensemble's models whose own top disease is the final one
    modelOutputs    each model's top diseases (XGBoost, knowledge model, logistic regression)
    context         what age, sex and month did
    outbreak        the local outbreak factors applied for the patient's city (from the backend's disease radar);
                    top[].probabilityWithoutOutbreak shows the result without them

`review()` runs the evidence-grounded review (Phase 7: StatPearls + MedGemma + sentence verification). It is slow
(about 30 s with a warm 27B, minutes on a cold start) and needs the MedGemma app deployed on Modal, so the backend
calls it only when the doctor asks.
"""
from __future__ import annotations

import logging
import math
import os
import threading
import time
from pathlib import Path

from .adapters.core import build_core_pipeline
from .data.diseases import DISEASE_IDS, DISEASE_LABELS, URGENCY
from .data.vocabulary import SYMPTOM_LABELS
from .models.train_core import MODEL_DIR
from .outbreak import clean_factors
from .pipeline import apply_evidence, ensemble
from .schemas import CaseInput, Findings, LabResult, Status

logger = logging.getLogger("medpilot.diagnosis_v2")

TOP = 3
MODEL_TYPE = ("Diagnosis 2.0: calibrated ensemble (XGBoost, symptom-knowledge model, logistic regression) over 30 "
              "diseases; age, sex and season priors; lab and vital-sign likelihood ratios; 90% conformal answer sets")
MODEL_TYPE_TABPFN = ("Diagnosis 2.0 research mode: calibrated ensemble (TabPFN-3, XGBoost, logistic regression) over 30 "
                     "diseases; age, sex and season priors; lab and vital-sign likelihood ratios; 90% conformal answer "
                     "sets refitted for this ensemble. TabPFN-3 licence: non-commercial research only")
IMPLIED_ONLY = {"fever"}  # "fever" implied by "high fever" is not a separate entry


def _logit(p: float, eps: float = 1e-6) -> float:
    p = min(1 - eps, max(eps, p))
    return math.log(p / (1 - p))


def _labs(labs: list[dict] | None) -> list[LabResult]:
    return [LabResult(code=l.get("code"), name=l.get("name"), value=l.get("value"), unit=l.get("unit"),
                      days_ago=l.get("daysAgo")) for l in labs or []]


def tabpfn_requested() -> bool:
    return os.environ.get("DIAGNOSIS_TABPFN", "").strip() == "1"


class DiagnosisV2Service:
    def __init__(self, model_dir: Path = MODEL_DIR, tabpfn: bool | None = None, tabpfn_remote=None) -> None:
        self.model_dir = Path(model_dir)
        self.pipeline = None
        self.research_pipeline = None     # research mode: + TabPFN-3 (DIAGNOSIS_TABPFN=1)
        self.research_error: str | None = None
        self.error: str | None = None
        self._review_pipeline = None
        self._review_lock = threading.Lock()
        self._dont_miss = None
        try:
            self.pipeline = build_core_pipeline(self.model_dir)
            if tabpfn_requested() if tabpfn is None else tabpfn:
                self._attach_tabpfn(tabpfn_remote)
            from .dont_miss import DontMissFinder
            from .questioning import SymptomTable

            table = self.model_dir / "symptom_table.json"
            self._dont_miss = DontMissFinder(SymptomTable.load(table)) if table.exists() else None
            if os.environ.get("DIAGNOSIS_V2_LLM_EXTRACTION", "").strip() == "1":
                self._attach_extraction()
        except FileNotFoundError as error:
            self.error = f"Diagnosis 2.0 models are not trained ({error.filename}). Run the training/*diagnosis_v2* scripts."
            logger.warning(self.error)

    # ---- state
    @property
    def ready(self) -> bool:
        return self.pipeline is not None

    @property
    def version(self) -> str | None:
        return self.pipeline.version if self.pipeline else None

    def review_status(self) -> dict:
        from .llm.modal_medgemma import MODELS, size_from_env

        try:
            size = size_from_env()
        except ValueError as error:
            return {"configured": False, "reason": str(error)}
        return {"configured": True, "model": MODELS[size][0], "size": size,
                "note": "needs the MedGemma app deployed on Modal (modal deploy cloud/medgemma_modal.py)"}

    def _attach_tabpfn(self, remote=None) -> None:
        from .adapters.core import tabpfn_available

        if not tabpfn_available(self.model_dir):
            self.research_error = "TabPFN research mode is not fitted (run training/fit_diagnosis_v2_tabpfn.py)."
            logger.warning(self.research_error)
            return
        self.research_pipeline = build_core_pipeline(self.model_dir, tabpfn=True, tabpfn_remote=remote)
        logger.info("Diagnosis 2.0 research mode: TabPFN-3 joins the ensemble (non-commercial licence, research only)")

    def research_status(self) -> dict:
        return {"requested": tabpfn_requested(), "active": self.research_pipeline is not None, "reason": self.research_error,
                "licence": "TabPFN-3: non-commercial research/evaluation only"}

    def _attach_extraction(self) -> None:
        """Optional: MedGemma reads the text when the matcher finds fewer than 2 symptoms (adds latency and cost)."""
        from .llm.extractor import LLMFallbackExtractor
        from .llm.modal_medgemma import ModalMedGemma

        backend = ModalMedGemma()
        for pipeline in (self.pipeline, self.research_pipeline):
            if pipeline is not None:
                pipeline.extractor = LLMFallbackExtractor(pipeline.extractor, backend)

    # ---- prediction
    @staticmethod
    def case(symptoms: list[str], vitals: dict | None = None, labs: list[dict] | None = None, age: float | None = None,
             sex: str | None = None, month: int | None = None, answers: dict | None = None,
             outbreak: dict | None = None) -> CaseInput:
        outbreak = outbreak or {}
        return CaseInput(symptoms=symptoms, age=age, sex=sex, vitals=vitals, labs=_labs(labs), month=month,
                         answers={k: bool(v) for k, v in (answers or {}).items() if k in SYMPTOM_LABELS},
                         outbreak=clean_factors(outbreak.get("factors")), outbreak_city=outbreak.get("city") or None)

    def predict(self, symptoms: list[str], vitals: dict | None = None, labs: list[dict] | None = None,
                age: float | None = None, sex: str | None = None, month: int | None = None,
                answers: dict | None = None, outbreak: dict | None = None) -> dict:
        if not self.ready:
            raise RuntimeError(self.error or "Diagnosis 2.0 is not loaded")
        case = self.case(symptoms, vitals, labs, age, sex, month, answers, outbreak)
        research = None
        if self.research_pipeline is not None:
            if case.answers:  # the follow-up question weights were validated without TabPFN
                research = {"tabpfn": False, "note": "Follow-up answers use the standard ensemble (its question weights "
                                                     "were validated without TabPFN)."}
            else:
                from .models.tabpfn_remote import TabPFNUnavailable

                try:
                    report = self.research_pipeline.diagnose(case)
                    response = self.to_response(case, report, self.research_pipeline)
                    response["researchMode"] = {"tabpfn": True, "note": None}
                    return response
                except TabPFNUnavailable as error:
                    logger.warning("TabPFN research mode fell back to the standard ensemble: %s", error)
                    research = {"tabpfn": False, "note": f"{error}. The standard ensemble answered."}
        report = self.pipeline.diagnose(case)
        response = self.to_response(case, report)
        if research is not None:
            response["researchMode"] = research
        return response

    def to_response(self, case: CaseInput, report, pipeline=None) -> dict:
        pipeline = pipeline or self.pipeline
        findings = report.findings
        labs_vitals = next((e for e in report.evidence if e.source == "labs_vitals"), None)
        context = next((e for e in report.evidence if e.source == "context"), None)
        outbreak = next((e for e in report.evidence if e.source == "outbreak"), None)
        items ={"present": [f for f in findings.items if f.present], "absent": [f for f in findings.items if not f.present]}
        base = {
            "engine": "v2",
            "modelVersion": pipeline.version,
            "modelType": MODEL_TYPE_TABPFN if any(m.name == "tabpfn" for m in pipeline.models) else MODEL_TYPE,
            "diseasesCovered": [{"id": d, "label": DISEASE_LABELS[d]} for d in DISEASE_IDS],
            "symptoms": {
                "used": [{"id": f.id, "label": f.label} for f in items["present"] if f.source in ("text", "answer", "llm")],
                "negated": [{"id": f.id, "label": f.label} for f in items["absent"]],
                "unrecognised": list(findings.unrecognised),
                "fromVitals": [{"id": f.id, "label": f.label, "from": f.evidence} for f in items["present"] if f.source == "vitals"],
                "fromAnswers": [{"id": f.id, "label": f.label, "present": f.present} for f in findings.items if f.source == "answer"],
                "fromLanguageModel": [{"id": f.id, "label": f.label, "quote": f.evidence} for f in items["present"] if f.source == "llm"],
            },
            "evidence": {"used": labs_vitals.used if labs_vitals else [], "notUsed": labs_vitals.not_used if labs_vitals else []},
            "context": {"used": context.used if context else [], "notUsed": context.not_used if context else []},
            "outbreak": {"city": case.outbreak_city,
                         "applied": [{"disease": u["disease"], "label": DISEASE_LABELS.get(u["disease"], u["disease"]),
                                      "factor": u["factor"]} for u in (outbreak.used if outbreak else [])],
                         "notUsed": outbreak.not_used if outbreak else []},
        }
        if report.status is Status.INSUFFICIENT:
            return {**base, "status": "insufficient_symptoms", "inScope": False, "abstained": False,
                    "message": report.message, "probabilities": [], "top": [], "answerSet": None, "nextQuestion": None,
                    "dontMiss": [], "agreement": None, "modelOutputs": []}

        weights = pipeline.answer_weights if (pipeline.answer_weights and case.answers) else pipeline.weights
        symptoms_only = ensemble(report.model_outputs, weights)  # before age/sex/season and lab evidence
        self._prefetch_leave_one_out(pipeline, findings)
        final = {d.disease: d.probability for d in report.diseases}
        # the same result without the local outbreak factors, so the report can show what the outbreak changed
        without_outbreak = (apply_evidence(symptoms_only, [e for e in report.evidence if e.source != "outbreak"])
                            if outbreak and outbreak.factors else None)
        if without_outbreak:
            # what the outbreak changed for each disease it raised (and for the top disease), with and without it
            shown = list(dict.fromkeys([*outbreak.factors, report.diseases[0].disease] if report.diseases else outbreak.factors))
            base["outbreak"]["impact"] = sorted(
                ({"disease": x, "label": DISEASE_LABELS.get(x, x), "factor": outbreak.factors.get(x, 1.0),
                  "probability": round(final.get(x, 0.0), 4), "probabilityWithoutOutbreak": round(without_outbreak.get(x, 0.0), 4)}
                 for x in shown), key=lambda r: -r["probability"])
        top = []
        for d in report.diseases[:TOP]:
            evidence_factors = []
            if labs_vitals:
                for u in labs_vitals.used:
                    effect = next((e["factor"] for e in u.get("effects", []) if e.get("disease") == d.disease), None)
                    if effect is not None:
                        evidence_factors.append({"name": u.get("name"), "finding": u.get("finding"), "factor": effect})
            if context and d.disease in context.factors:
                described = ", ".join(f"{u['item']} {u['value']}" for u in context.used)
                evidence_factors.append({"name": "Age, sex and season", "finding": described,
                                         "factor": round(context.factors[d.disease], 3)})
            if outbreak and d.disease in outbreak.factors:
                evidence_factors.append({"name": f"Local outbreak ({case.outbreak_city or 'patient city'})",
                                         "finding": "disease radar: active outbreak signal",
                                         "factor": outbreak.factors[d.disease]})
            combined = math.prod(d.factors.values()) if d.factors else 1.0
            top.append({"disease": d.disease, "label": d.label, "probability": round(d.probability, 4),
                        "symptomProbability": round(symptoms_only.get(d.disease, 0.0), 4),
                        **({"probabilityWithoutOutbreak": round(without_outbreak.get(d.disease, 0.0), 4)}
                           if without_outbreak else {}),
                        "symptomFactors": self._symptom_factors(findings, d.disease, symptoms_only, weights, pipeline),
                        "evidenceFactors": evidence_factors, "combinedEvidenceFactor": round(combined, 4),
                        "urgency": URGENCY.get(d.disease)})

        answer_set = report.answer_set
        uncertain = report.status is Status.UNCERTAIN
        message = None
        if uncertain and answer_set:
            names = ", ".join(DISEASE_LABELS.get(x, x) for x in answer_set.diseases)
            message = (f"The model is not sure: the 90% answer set holds {len(answer_set.diseases)} diseases ({names}). "
                       "Answer the suggested question or order the suggested tests to narrow it.")
        q = report.next_question
        return {
            **base,
            "status": "uncertain" if uncertain else "ok",
            "inScope": True,
            "abstained": uncertain,
            "abstentionThreshold": None,  # Diagnosis 2.0 uses conformal answer sets instead of one threshold
            "message": message,
            "probabilities": [{"disease": d, "label": DISEASE_LABELS[d], "probability": round(p, 4)}
                              for d, p in sorted(final.items(), key=lambda x: -x[1])],
            "top": top,
            "answerSet": {"diseases": [{"id": x, "label": DISEASE_LABELS.get(x, x), "probability": round(final.get(x, 0.0), 4)}
                                       for x in answer_set.diseases],
                          "coverage": answer_set.coverage, "method": answer_set.method} if answer_set else None,
            "nextQuestion": {"symptom": q.target, "label": SYMPTOM_LABELS.get(q.target, q.target),
                             "text": f"Does the patient have {SYMPTOM_LABELS.get(q.target, q.target).lower()}?",
                             "expectedGain": round(q.expected_gain, 3)} if q else None,
            "dontMiss": self._dont_miss.find(report) if self._dont_miss else [],
            "agreement": report.agreement,
            "modelOutputs": [{"model": o.model, "top": [{"disease": k, "probability": round(v, 4)} for k, v in
                                                        sorted(o.probabilities.items(), key=lambda x: -x[1])[:3]]}
                             for o in report.model_outputs],
        }

    @staticmethod
    def _entered(findings: Findings) -> set[str]:
        present = findings.present
        return present - IMPLIED_ONLY if {"fever_high", "fever_low"} & present else set(present)

    def _prefetch_leave_one_out(self, pipeline, findings: Findings) -> None:
        """A remote model (TabPFN) gets every leave-one-out case in one call instead of one call per symptom."""
        from .data.ddxplus import _expand

        remote = [m for m in pipeline.models if hasattr(m, "prefetch")]
        if not remote:
            return
        entered = self._entered(findings)
        sets = [Findings(items=[f for f in findings.items if f.present and f.id in _expand(entered - {s})]).present
                for s in sorted(entered)]
        for model in remote:
            model.prefetch(sets)

    def _symptom_factors(self, findings: Findings, disease: str, full: dict, weights: dict, pipeline=None,
                         limit: int = 5) -> list[dict]:
        """Leave-one-out, as v1: what each entered symptom does to this disease (the rest kept)."""
        from .data.ddxplus import _expand

        pipeline = pipeline or self.pipeline
        entered = self._entered(findings)
        p_full = full.get(disease, 0.0)
        rows = []
        for s in sorted(entered):
            kept = _expand(entered - {s})
            reduced = Findings(items=[f for f in findings.items if (f.present and f.id in kept) or not f.present])
            outputs = [m.predict(reduced) for m in pipeline.models]
            p_without = ensemble(outputs, weights).get(disease, 0.0)
            rows.append({"symptom": s, "label": SYMPTOM_LABELS.get(s, s), "effect": round(p_full - p_without, 4),
                         "oddsRatio": round(math.exp(_logit(p_full) - _logit(p_without)), 3)})
        rows.sort(key=lambda r: -abs(math.log(max(r["oddsRatio"], 1e-9))))
        return rows[:limit]

    # ---- review (on demand)
    def _reviewer_pipeline(self):
        if self._review_pipeline is None:
            with self._review_lock:
                if self._review_pipeline is None:
                    from .adapters.core import attach_llm

                    self._review_pipeline = attach_llm(build_core_pipeline(self.model_dir), model_dir=self.model_dir)
        return self._review_pipeline

    def review(self, symptoms: list[str], vitals: dict | None = None, labs: list[dict] | None = None,
               age: float | None = None, sex: str | None = None, month: int | None = None,
               answers: dict | None = None, outbreak: dict | None = None) -> dict:
        if not self.ready:
            raise RuntimeError(self.error or "Diagnosis 2.0 is not loaded")
        started = time.time()
        pipeline = self._reviewer_pipeline()
        case = self.case(symptoms, vitals, labs, age, sex, month, answers, outbreak)
        report = pipeline.diagnose(case)
        review = pipeline.review(case, report)
        result = {"diagnosis": self.to_response(case, report), "seconds": round(time.time() - started, 1)}
        if review is None:
            return {**result, "reviewed": False,
                    "reason": "No review is needed: the model is confident and no serious disease is a real possibility."
                    if report.status is not Status.INSUFFICIENT else "Too few symptoms were recognised to review."}
        details = review.details or {}
        claims = [c for c in details.get("claims", []) if c.get("status") == "supported"]
        source_disease = {s["n"]: s.get("disease") for s in (review.citations or [])}

        def sceptic_guide(c: dict) -> dict | None:
            """What a sceptic objection means for this patient (ask, examine, test...), from the patient's findings."""
            if c.get("part") != "objection":
                return None
            from .llm.sceptic_guide import guide

            disease = c.get("disease") or next((source_disease.get(n) for n in c.get("citations", []) if source_disease.get(n)), None)
            return guide(c["text"], report.findings, disease)

        return {**result, "reviewed": True, "review": {
            "model": review.backend, "mode": details.get("mode"), "evidence": details.get("evidence", False),
            "verified": review.verified, "text": review.text,
            "claims": [{"text": c["text"], "citations": c["citations"], "role": c.get("role"), "part": c.get("part"),
                        "disease": c.get("disease"), "test": c.get("test"),
                        **({"guide": g} if (g := sceptic_guide(c)) else {})} for c in claims],
            "fit": details.get("diseases", []),
            "citations": review.citations, "dontMiss": review.dont_miss,
            "tests": details.get("tests_supported", []),
            "counts": details.get("counts"), "chapters": [s.get("chapter") for s in details.get("searched", [])],
            "fallbackReason": details.get("fallback_reason"), "error": details.get("error"),
            "seconds": details.get("seconds")}}
