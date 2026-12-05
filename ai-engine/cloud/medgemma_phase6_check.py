"""Phase 6-7 check: our extractor and the evidence-grounded reviewer with the real MedGemma (a few sample cases).

The pipeline, the StatPearls search and the sentence checker run locally; only the language-model calls go to
Modal (de-identified sample text, no patients).
Prints, per case: what the matcher found alone, what MedGemma added, our diagnosis, and the checked review.

Run from the ai-engine folder (about 2 minutes on an L4, ~$0.05):
    python -m modal run cloud/medgemma_phase6_check.py::check
    python -m modal run cloud/medgemma_phase6_check.py::check --size 27b     # A100: ask before running (costs more)
"""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from medgemma_modal import DEFAULT_MODEL, MODEL_27B, MedGemma, MedGemma27, MedGemma27HF, app  # noqa: E402

CASES = [
    {"name": "Roman Urdu, dengue-like", "symptoms": ["tez bukhar 4 din se, aankhon ke peeche dard, jism par laal daane"],
     "age": 25, "sex": "female", "month": 8},
    {"name": "Roman Urdu, vague (matcher finds little)", "symptoms": ["khane ke baad pait ke upar jalan, khatti dakaar"],
     "age": 40, "sex": "male", "month": 3},
    {"name": "Roman Urdu, chest (emergency)", "symptoms": ["seene mein dabao, baayen baazu mein dard, bohat paseena"],
     "age": 58, "sex": "male", "month": 12},
    {"name": "English, child cough", "symptoms": ["coughing fits at night, vomits after coughing, whooping sound"],
     "age": 6, "sex": "male", "month": 2},
]


class RemoteBackend:
    """LLMBackend over the Modal class inside this `modal run` (no deployment needed)."""

    name = "medgemma_modal"

    def __init__(self, size: str) -> None:
        self.size = size
        self.model_id = MODEL_27B if size.startswith("27b") else DEFAULT_MODEL
        self.remote = {"27b": MedGemma27, "27b-hf": MedGemma27HF}.get(size, MedGemma)()

    def available(self) -> bool:
        return True

    def generate(self, system, prompt, max_tokens=512, temperature=0.0):
        from diagnosis_v2.llm.base import Completion

        started = time.time()
        out = self.remote.generate.remote(system, prompt, max_tokens, temperature)
        return Completion(text=out["text"], backend=self.name, model=self.model_id, seconds=round(time.time() - started, 2))


@app.local_entrypoint()
def check(size: str = "4b") -> None:
    from diagnosis_v2.adapters.core import attach_llm, build_core_pipeline
    from diagnosis_v2.schemas import CaseInput

    backend = RemoteBackend(size)
    matcher_only = build_core_pipeline()
    pipeline = attach_llm(build_core_pipeline(), backend)
    results = []
    for c in CASES:
        case = CaseInput(symptoms=c["symptoms"], age=c["age"], sex=c["sex"], month=c["month"])
        before = matcher_only.extractor.extract(case)
        report = pipeline.diagnose(case)
        llm = pipeline.extractor.last
        review = pipeline.review(case, report)
        added = sorted(f.id for f in report.findings.items if f.source == "llm")
        row = {"case": c["name"], "matcher_found": sorted(before.present),
               "llm_called_for_extraction": llm is not None, "llm_added": added,
               "llm_quotes": {f.id: f.evidence for f in report.findings.items if f.source == "llm"},
               "llm_dropped_ids": llm.dropped if llm else [],
               "llm_raw": llm.raw if llm else None,
               "status": report.status.value,
               "top3": [(d.disease, round(d.probability, 3)) for d in report.diseases[:3]],
               "answer_set": report.answer_set.diseases if report.answer_set else None,
               "review": None if review is None else {"verified": review.verified, "text": review.text,
                                                      "mode": review.details.get("mode"),
                                                      "evidence": review.details.get("evidence"),
                                                      "chapters": [q.get("chapter") for q in review.details.get("searched", [])],
                                                      "counts": review.details.get("counts"),
                                                      "claims": [(x["role"], x["status"], x["text"]) for x in review.details.get("claims", [])],
                                                      "citations": review.citations,
                                                      "dont_miss": review.dont_miss,
                                                      "fallback_reason": review.details.get("fallback_reason"),
                                                      "dropped": review.details.get("dropped"),
                                                      "error": review.details.get("error"),
                                                      "raw": review.details.get("raw"),
                                                      "seconds": review.details.get("seconds")}}
        results.append(row)
        print(f"\n=== {c['name']}\n{json.dumps(row, indent=1, ensure_ascii=False)}")
    out = Path(__file__).resolve().parents[1] / "models" / "diagnosis_v2" / f"phase6_check_{size}.json"
    out.write_text(json.dumps(results, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"\nsaved {out}")
