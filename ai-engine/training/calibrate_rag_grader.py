"""Calibrates the grading thresholds of the corrective retriever on labelled questions.

For each question: the library's 8 graded candidates (exactly as rag/corrective.py picks them) and the best
cross-encoder score. Questions are labelled "in" (a clinical review book should answer them) or "out" (not
medical, or about events and trial results too recent or too specific for a review book). A good RELEVANT_SCORE
puts no "out" question in the "correct" band; a good KEEP_SCORE puts few "in" questions in the "incorrect" band.

    python training/calibrate_rag_grader.py              # StatPearls, current thresholds from rag/config.py

Writes models/rag/<library>/grader_calibration.json. This is a small sanity set for choosing thresholds, not the
evaluation; Phase 6 measures answer quality on PubMedQA / MedQA.
"""
import argparse
import json
import statistics
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from rag import config  # noqa: E402
from rag.corrective import decide  # noqa: E402
from rag.grader import MedCPTCrossEncoder  # noqa: E402
from rag.query_rewrite import asks_for_recent_evidence  # noqa: E402
from rag.retriever import Retriever  # noqa: E402

IN_SCOPE = [
    "What fluids should be given in dengue with warning signs?",
    "Which drugs eradicate Helicobacter pylori?",
    "What is the dose of amoxicillin for acute otitis media in children?",
    "First-line treatment for uncomplicated falciparum malaria",
    "How is typhoid fever diagnosed?",
    "What are the diagnostic criteria for diabetic ketoacidosis?",
    "How is diabetic ketoacidosis treated?",
    "What is the first-line drug for type 2 diabetes?",
    "Which antihypertensive is preferred in pregnancy?",
    "What are the signs of digoxin toxicity?",
    "How is anaphylaxis treated?",
    "What causes nephrotic syndrome in children?",
    "What is the treatment of status epilepticus?",
    "What are the symptoms of hypothyroidism?",
    "How is pulmonary embolism diagnosed?",
    "What is the Glasgow Coma Scale?",
    "What is the antidote for paracetamol overdose?",
    "How long is the treatment for drug-sensitive pulmonary tuberculosis?",
    "What are the complications of measles?",
    "What vaccine schedule is recommended for hepatitis B?",
    "How is iron deficiency anemia treated?",
    "What are the risk factors for preeclampsia?",
    "How is acute appendicitis diagnosed?",
    "When is a CT scan indicated after head injury?",
    "What is the management of an acute asthma exacerbation?",
    "What are the side effects of metformin?",
    "How is hyperkalemia treated?",
    "What are the features of Kawasaki disease?",
]
OUT_OF_SCOPE = [
    "What is the capital of France?",
    "How to fix a car engine that overheats",
    "Who won the football world cup in 2022?",
    "Best recipe for chocolate chip cookies",
    "How do I reset my router password?",
    "Results of the 2026 phase 3 trial of donanemab versus lecanemab head to head",
    "What did the WHO announce about mpox in November 2026?",
    "Which hospitals in Lahore have the shortest emergency waiting times this month?",
    "What was the hazard ratio in the SURMOUNT-MMO trial for tirzepatide?",
    "What price does the government set for insulin glargine in Pakistan in 2026?",
    "Stock market forecast for pharmaceutical companies next quarter",
    "How many beds does Mayo Clinic Rochester have in 2026?",
]


def band(score: float) -> str:
    return decide(score)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--library", default=config.DEFAULT_LIBRARY)
    args = parser.parse_args()

    retriever, grader = Retriever(args.library), MedCPTCrossEncoder()
    rows = []
    started = time.time()
    for label, questions in (("in", IN_SCOPE), ("out", OUT_OF_SCOPE)):
        for question in questions:
            hits = retriever.candidates(question)[:config.CANDIDATES_GRADED]
            scores = grader.score(question, [h.passage for h in hits])
            top = max(range(len(scores)), key=scores.__getitem__)
            recent = asks_for_recent_evidence(question)
            route = "library only" if band(scores[top]) == "correct" and not recent else (
                "PubMed only" if band(scores[top]) == "incorrect" else "library + PubMed")
            rows.append({"label": label, "question": question, "best": round(scores[top], 2),
                         "band": band(scores[top]), "recent": recent, "route": route,
                         "topPassage": f"{hits[top].passage.title} / {hits[top].passage.section}",
                         "scores": [round(s, 2) for s in scores]})
            print(f"  {label:3} {scores[top]:6.2f} {band(scores[top]):9} {route:16} {question[:64]}")

    summary = {}
    for label in ("in", "out"):
        best = [r["best"] for r in rows if r["label"] == label]
        summary[label] = {"questions": len(best), "bestMin": min(best), "bestMedian": statistics.median(best),
                          "bestMax": max(best),
                          "bands": {b: sum(r["band"] == b for r in rows if r["label"] == label)
                                    for b in ("correct", "ambiguous", "incorrect")},
                          "routes": {r: sum(row["route"] == r for row in rows if row["label"] == label)
                                     for r in ("library only", "library + PubMed", "PubMed only")}}
    report = {"library": args.library, "crossEncoder": config.CROSS_ENCODER,
              "thresholds": {"relevant": config.RELEVANT_SCORE, "keep": config.KEEP_SCORE},
              "candidatesGraded": config.CANDIDATES_GRADED, "summary": summary, "questions": rows,
              "seconds": round(time.time() - started)}
    out = config.LIBRARIES_DIR / args.library / "grader_calibration.json"
    out.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(summary, indent=2))
    print(f"written to {out} ({report['seconds']} s)")


if __name__ == "__main__":
    main()
