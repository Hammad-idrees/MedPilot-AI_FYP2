"""Checks the sentence verifier (rag/verify.py) on claims written against two real StatPearls passages.

21 claims, each labelled: supported (a paraphrase of the passage), wrong number (a dose or duration changed),
contradicted (the passage says the opposite) and absent (true medicine the passage does not state). Only the
first kind should be marked supported. Run from the ai-engine folder:

    python training/check_rag_verifier.py

Result on 2026-12-03 (MoritzLaurer/DeBERTa-v3-base-mnli-fever-anli, float32, laptop CPU): 21/21 correct at
entailment >= 0.5; supported claims scored 0.92-0.99, all others 0.07 or less; ~0.74 s a claim. The alternative
cross-encoder/nli-deberta-v3-base scored at most 0.14 on the supported claims and was rejected.
"""
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from rag import config  # noqa: E402
from rag.retriever import Retriever  # noqa: E402
from rag.verify import NLIModel, missing_numbers  # noqa: E402

QUESTIONS = {
    "AOM": "What is the dose of amoxicillin for acute otitis media in children?",
    "HP": "Which drugs eradicate Helicobacter pylori?",
}
CASES = [
    ("AOM", "support", "High-dose oral amoxicillin for 10 days is the antibiotic of choice for bacterial acute otitis media in patients without penicillin allergy."),
    ("AOM", "support", "For penicillin-allergic children, a single dose of azithromycin 10 mg/kg is an option recommended by the AAP."),
    ("AOM", "support", "If symptoms do not improve on high-dose amoxicillin, amoxicillin-clavulanate at 90 mg/kg/d of amoxicillin should be given."),
    ("AOM", "support", "When the eardrum is perforated, topical antibiotics such as ofloxacin are preferred over systemic antibiotics."),
    ("AOM", "support", "Pain in acute otitis media can be controlled with NSAIDs, acetaminophen or topical lidocaine."),
    ("AOM", "wrong number", "High-dose amoxicillin should be given orally for 5 days."),
    ("AOM", "wrong number", "Azithromycin is given as a single dose of 30 mg/kg in penicillin allergy."),
    ("AOM", "wrong number", "Cefdinir is dosed at 40 mg/kg/d."),
    ("AOM", "contradicted", "Ciprofloxacin is the first-line antibiotic for acute otitis media."),
    ("AOM", "contradicted", "Systemic antibiotics are preferred over topical ones when the tympanic membrane is perforated."),
    ("AOM", "absent", "Tympanostomy tubes are indicated after three episodes of otitis media in six months."),
    ("AOM", "absent", "Acute otitis media is most common between 6 and 24 months of age."),
    ("HP", "support", "Treatment-naive patients with unknown susceptibility should receive 14 days of bismuth quadruple therapy."),
    ("HP", "support", "Bismuth quadruple therapy consists of a proton pump inhibitor, bismuth, tetracycline and metronidazole."),
    ("HP", "support", "Clarithromycin-containing regimens should be reserved for patients with confirmed susceptibility."),
    ("HP", "support", "Every patient with confirmed active H pylori infection should receive eradication therapy."),
    ("HP", "wrong number", "Bismuth quadruple therapy is given for 7 days."),
    ("HP", "contradicted", "Clarithromycin triple therapy is the recommended first-line regimen for all patients regardless of susceptibility."),
    ("HP", "contradicted", "Eradicating H pylori reverses intestinal metaplasia."),
    ("HP", "absent", "Vonoprazan dual therapy achieves eradication rates above 90 percent."),
    ("HP", "absent", "A urea breath test should confirm eradication four weeks after treatment."),
]


def main() -> None:
    retriever, model = Retriever(config.DEFAULT_LIBRARY), NLIModel()
    passages = {key: retriever.candidates(q, 4)[0].passage for key, q in QUESTIONS.items()}
    for key, p in passages.items():
        print(f"{key}: {p.title} / {p.section}")
    model.predict([(passages["AOM"].text, "warm-up")])
    started = time.perf_counter()
    predictions = model.predict([(passages[key].text, claim) for key, _, claim in CASES])
    seconds = (time.perf_counter() - started) / len(CASES)

    correct = 0
    for (key, label, claim), p in zip(CASES, predictions):
        nli_ok = p["entailment"] >= config.NLI_ENTAILMENT
        numbers_missing = missing_numbers(claim, [passages[key].text])
        supported = nli_ok and not numbers_missing
        correct += supported == (label == "support")
        flag = "SUPPORTED" if supported else ("numbers " + ",".join(numbers_missing) if numbers_missing else "-")
        print(f"  [{label:12}] entail {p['entailment']:.2f} contra {p['contradiction']:.2f}  {flag:12} {claim[:70]}")
    print(f"\n{correct}/{len(CASES)} correct ({config.NLI_MODEL}, entailment >= {config.NLI_ENTAILMENT}); "
          f"{seconds * 1000:.0f} ms a claim")


if __name__ == "__main__":
    main()
