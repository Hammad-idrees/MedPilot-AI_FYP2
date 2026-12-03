"""MedCPT encoders: turn a question or a passage into a 768-number vector.

The query and article encoders are two halves of one model (contrastively trained by NCBI on PubMed search
logs): a question and the passages that answer it land close together, measured by inner product. Both are
loaded lazily, so importing this module costs nothing until text is actually encoded.

`Embedder` is the interface the index and retriever depend on; tests swap in a small fake.
"""
from __future__ import annotations

import logging
import threading
from typing import Protocol, Sequence

import numpy as np

from . import config

logger = logging.getLogger("medpilot.rag")


class Embedder(Protocol):
    dim: int

    def embed_queries(self, queries: Sequence[str]) -> np.ndarray: ...

    def embed_passages(self, pairs: Sequence[tuple[str, str]]) -> np.ndarray: ...


class MedCPTEmbedder:
    """CPU inference with Hugging Face transformers. The [CLS] vector of the last layer is the embedding."""

    dim = config.EMBEDDING_DIM

    def __init__(self, query_model: str = config.QUERY_ENCODER, article_model: str = config.ARTICLE_ENCODER,
                 batch_size: int = config.EMBED_BATCH_SIZE) -> None:
        self.query_model_name = query_model
        self.article_model_name = article_model
        self.batch_size = batch_size
        self._loaded: dict[str, tuple] = {}
        self._lock = threading.Lock()

    def _load(self, name: str) -> tuple:
        with self._lock:
            if name not in self._loaded:
                # imported here so the rest of the engine runs without the deep-learning stack installed
                import torch
                from transformers import AutoModel, AutoTokenizer

                logger.info("loading %s (first use downloads it once)", name)
                tokenizer = AutoTokenizer.from_pretrained(name)
                model = AutoModel.from_pretrained(name)
                model.eval()
                self._loaded[name] = (tokenizer, model, torch)
            return self._loaded[name]

    def _encode(self, name: str, inputs: list, max_tokens: int) -> np.ndarray:
        tokenizer, model, torch = self._load(name)
        vectors = []
        with torch.inference_mode():
            for start in range(0, len(inputs), self.batch_size):
                batch = inputs[start:start + self.batch_size]
                encoded = tokenizer(batch, truncation=True, padding=True, max_length=max_tokens, return_tensors="pt")
                output = model(**encoded).last_hidden_state[:, 0, :]
                vectors.append(output.float().numpy())
        if not vectors:
            return np.zeros((0, self.dim), dtype=np.float32)
        return np.ascontiguousarray(np.vstack(vectors), dtype=np.float32)

    def embed_queries(self, queries: Sequence[str]) -> np.ndarray:
        return self._encode(self.query_model_name, list(queries), config.QUERY_MAX_TOKENS)

    def embed_passages(self, pairs: Sequence[tuple[str, str]]) -> np.ndarray:
        """Each passage is encoded as the pair (title, text), the way MedCPT's article encoder was trained."""
        return self._encode(self.article_model_name, [[title or "", text] for title, text in pairs], config.ARTICLE_MAX_TOKENS)
