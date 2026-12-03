"""Sentence verification: is each sentence of a generated summary supported by the source it cites?

Two independent checks, both against the cited sources only:

1. Numbers. Every number in the sentence (a dose, a duration, a percentage) must appear in a cited passage. A
   wrong dose is the most dangerous error a summary can make and the easiest to check exactly.
2. Entailment. A natural-language-inference (NLI) model reads the passage and the sentence and estimates whether
   the passage entails it, contradicts it, or neither. The relevance grader cannot do this: it scores whether a
   passage is about the question, not whether it states the claim.

A sentence is kept only when both checks pass. The verdicts:
    supported      entailed by a cited passage, numbers present
    contradicted   a cited passage contradicts it
    unsupported    neither (the sources do not say it), or a number is missing from the sources
    uncited        it cites no source in the list
"""
from __future__ import annotations

import logging
import re
import threading
from typing import Protocol, Sequence

from . import config

logger = logging.getLogger("medpilot.rag")

SUPPORTED, CONTRADICTED, UNSUPPORTED, UNCITED = "supported", "contradicted", "unsupported", "uncited"

_NUMBER_WORDS = {w: str(i) for i, w in enumerate(
    "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen "
    "seventeen eighteen nineteen twenty".split())}
_NUMBER = re.compile(r"(?<![A-Za-z])\d+(?:[.,]\d+)?")


def numbers_in(text: str) -> set[str]:
    """Numbers as written in digits, plus number words up to twenty ('three episodes' -> '3').
    '1,000' and '1000' are the same number; '0.5' stays '0.5'."""
    found = {m.group().replace(",", "") if re.fullmatch(r"\d{1,3}(,\d{3})+", m.group()) else m.group().replace(",", ".")
             for m in _NUMBER.finditer(text)}
    for word in re.findall(r"[a-z]+", text.lower()):
        if word in _NUMBER_WORDS:
            found.add(_NUMBER_WORDS[word])
    return found


def missing_numbers(sentence: str, premises: Sequence[str]) -> list[str]:
    available = set().union(*(numbers_in(p) for p in premises)) if premises else set()
    # citation markers such as "[2]" are not claims
    claimed = numbers_in(re.sub(r"\[\d+(?:\s*,\s*\d+)*\]", " ", sentence))
    return sorted(claimed - available, key=lambda n: (len(n), n))


class EntailmentModel(Protocol):
    def predict(self, pairs: Sequence[tuple[str, str]]) -> list[dict]: ...  # [{"entailment": p, "contradiction": p}]


class NLIModel:
    """A cross-encoder NLI model (premise, hypothesis) -> probabilities. Loaded on first use; GPU when available."""

    def __init__(self, model_name: str = config.NLI_MODEL, batch_size: int = config.GRADE_BATCH_SIZE) -> None:
        self.model_name = model_name
        self.batch_size = batch_size
        self._loaded: tuple | None = None
        self._lock = threading.Lock()

    def _load(self) -> tuple:
        with self._lock:
            if self._loaded is None:
                import torch
                from transformers import AutoModelForSequenceClassification, AutoTokenizer

                logger.info("loading %s (first use downloads it once)", self.model_name)
                device = "cuda" if torch.cuda.is_available() else "cpu"
                tokenizer = AutoTokenizer.from_pretrained(self.model_name)
                # the checkpoint is stored in float16, which transformers keeps; on a CPU that is ~20x slower
                # (measured: 19-34 s a claim instead of 1.2 s), so it is converted to float32
                model = AutoModelForSequenceClassification.from_pretrained(self.model_name).float().to(device).eval()
                labels = {i: name.lower() for i, name in model.config.id2label.items()}
                if not {"entailment", "contradiction"} <= set(labels.values()):
                    raise RuntimeError(f"{self.model_name} has labels {labels}, not an NLI model")
                self._loaded = (tokenizer, model, torch, device, labels)
            return self._loaded

    def predict(self, pairs: Sequence[tuple[str, str]]) -> list[dict]:
        if not pairs:
            return []
        tokenizer, model, torch, device, labels = self._load()
        results: list[dict] = []
        with torch.inference_mode():
            for start in range(0, len(pairs), self.batch_size):
                batch = pairs[start:start + self.batch_size]
                encoded = tokenizer([p for p, _ in batch], [h for _, h in batch], truncation="only_first",
                                    padding=True, max_length=config.NLI_MAX_TOKENS, return_tensors="pt").to(device)
                for row in model(**encoded).logits.softmax(-1).float().cpu().tolist():
                    probs = {labels[i]: p for i, p in enumerate(row)}
                    results.append({"entailment": probs["entailment"], "contradiction": probs["contradiction"]})
        return results


def _overlap(claim: str, passage: str) -> int:
    words = set(re.findall(r"[a-z0-9]+", passage.lower()))
    return sum(w in words for w in set(re.findall(r"[a-z0-9]+", claim.lower())))


def verify_claims(claims: Sequence[dict], sources: Sequence[dict], model: EntailmentModel) -> list[dict]:
    """claims: [{"text", "citations": [n, ...]}]; sources: [{"n", "passages": [{"id", "text"}]}].
    Returns one verdict per claim, in order.

    NLI is the slow step (~1.2 s a pair on the laptop CPU), so it runs in two rounds: first each claim against the
    cited passage sharing most words with it; then the other cited passages, only for claims not yet supported."""
    by_number = {s["n"]: s for s in sources}
    plans = []
    for claim in claims:
        cited = [by_number[n] for n in dict.fromkeys(claim.get("citations") or []) if n in by_number]
        passages = [(s["n"], p) for s in cited for p in s["passages"]]
        passages.sort(key=lambda item: _overlap(claim["text"], item[1]["text"]), reverse=True)
        plans.append((claim, passages, []))  # third item: [(passage, prediction)] as they are computed

    def run(round_pairs: list[tuple[int, tuple]]) -> None:
        predictions = model.predict([(p["text"], plans[i][0]["text"]) for i, (_, p) in round_pairs])
        for (i, passage), prediction in zip(round_pairs, predictions):
            plans[i][2].append((passage, prediction))

    run([(i, passages[0]) for i, (_, passages, _) in enumerate(plans) if passages])
    run([(i, passage) for i, (_, passages, done) in enumerate(plans)
         if passages and done[0][1]["entailment"] < config.NLI_ENTAILMENT for passage in passages[1:]])

    verdicts = []
    for claim, passages, scored in plans:
        if not passages:
            verdicts.append({"status": UNCITED, "detail": "The sentence does not cite a listed source.",
                             "entailment": None, "contradiction": None, "missingNumbers": [], "bestPassage": None})
            continue
        (best_n, best_passage), best = max(scored, key=lambda item: item[1]["entailment"])
        contradiction = max(p["contradiction"] for _, p in scored)
        # the numbers must be in the passage(s) that support the sentence, not just anywhere in the cited sources:
        # a "5" elsewhere in a chapter must not vouch for "give it for 5 days"
        entailing = [p["text"] for (_, p), pred in scored if pred["entailment"] >= config.NLI_ENTAILMENT]
        missing = missing_numbers(claim["text"], entailing or [best_passage["text"]])
        if missing:
            status, detail = UNSUPPORTED, f"Not in the supporting source: {', '.join(missing)}."
        elif best["entailment"] >= config.NLI_ENTAILMENT:
            status, detail = SUPPORTED, f"Supported by source [{best_n}]."
        elif contradiction >= config.NLI_CONTRADICTION:
            status, detail = CONTRADICTED, "A cited source says otherwise."
        else:
            status, detail = UNSUPPORTED, "The cited sources do not state this."
        verdicts.append({"status": status, "detail": detail, "entailment": round(best["entailment"], 3),
                         "contradiction": round(contradiction, 3), "missingNumbers": missing,
                         "bestPassage": best_passage["id"]})
    return verdicts
