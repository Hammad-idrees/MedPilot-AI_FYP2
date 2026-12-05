"""Client for MedGemma served on Modal (cloud/medgemma_modal.py).

Two sizes, one switch (MEDGEMMA_MODEL):
  4b   google/medgemma-4b-it        L4 GPU   the everyday model in the app (fast, cheap)
  27b  google/medgemma-27b-text-it  A100-80GB  offline comparison and review-quality check; demo day only (vLLM)
  27b-hf  the same 27B without vLLM: fallback if vLLM fails (slow)

Only de-identified clinical text is sent (symptoms, age, results), never names or record identifiers: the caller
builds the prompt from the report, which holds no identifiers.
"""
from __future__ import annotations

import os
import time

from .base import BackendUnavailable, Completion

APP_NAME = "medpilot-medgemma"
MODELS = {  # size -> (Hugging Face id, Modal class in cloud/medgemma_modal.py)
    "4b": ("google/medgemma-4b-it", "MedGemma"),
    "27b": ("google/medgemma-27b-text-it", "MedGemma27"),        # vLLM (fast)
    "27b-hf": ("google/medgemma-27b-text-it", "MedGemma27HF"),   # plain transformers fallback (slow)
}
DEFAULT_SIZE = "4b"


def size_from_env() -> str:
    size = os.environ.get("MEDGEMMA_MODEL", DEFAULT_SIZE).strip().lower()
    if size not in MODELS:
        raise ValueError(f"MEDGEMMA_MODEL must be one of {sorted(MODELS)}, not {size!r}")
    return size


class ModalMedGemma:
    name = "medgemma_modal"

    def __init__(self, size: str | None = None) -> None:
        self.size = size or size_from_env()
        if self.size not in MODELS:
            raise ValueError(f"unknown MedGemma size {self.size!r}; use one of {sorted(MODELS)}")
        self.model_id, self.class_name = MODELS[self.size]
        self._remote = None

    def _cls(self):
        if self._remote is None:
            try:
                import modal

                self._remote = modal.Cls.from_name(APP_NAME, self.class_name)()
            except Exception as error:  # not installed, not logged in, or the app is not deployed
                raise BackendUnavailable(f"MedGemma {self.size} on Modal is not available: {error}") from error
        return self._remote

    def available(self) -> bool:
        try:
            self._cls()
            return True
        except BackendUnavailable:
            return False

    def generate(self, system: str, prompt: str, max_tokens: int = 512, temperature: float = 0.0) -> Completion:
        started = time.time()
        try:
            out = self._cls().generate.remote(system, prompt, max_tokens, temperature)
        except BackendUnavailable:
            raise
        except Exception as error:
            raise BackendUnavailable(f"MedGemma {self.size} on Modal failed: {error}") from error
        return Completion(text=out["text"], backend=self.name, model=self.model_id, seconds=round(time.time() - started, 2))
