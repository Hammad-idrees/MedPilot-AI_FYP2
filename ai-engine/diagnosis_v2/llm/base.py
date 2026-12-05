"""The interface every language-model backend implements, so the reviewer can switch between them."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol, runtime_checkable


@dataclass
class Completion:
    text: str
    backend: str
    model: str
    seconds: float


class BackendUnavailable(RuntimeError):
    """The backend cannot be reached or is not configured (not deployed, no credentials, no network)."""


@runtime_checkable
class LLMBackend(Protocol):
    name: str

    def available(self) -> bool: ...

    def generate(self, system: str, prompt: str, max_tokens: int = 512, temperature: float = 0.0) -> Completion: ...
