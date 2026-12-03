"""The retriever: a question in, the closest passages of a library out.

This is the first stage of the corrective RAG pipeline; later phases grade these hits, fall back to live PubMed
when they are weak, and write a cited answer from the ones that pass.
"""
from __future__ import annotations

import logging
import threading
import time
from pathlib import Path

from . import config
from .embedder import Embedder, MedCPTEmbedder
from .index import SearchHit, VectorIndex

logger = logging.getLogger("medpilot.rag")


class RetrievalUnavailable(RuntimeError):
    """The library is not built or the RAG dependencies are not installed."""


def dependencies_installed() -> bool:
    try:
        import faiss  # noqa: F401
        import torch  # noqa: F401
        import transformers  # noqa: F401
    except ImportError:
        return False
    return True


class Retriever:
    """Loads a library on first use (not at engine start-up), so the engine boots fast and runs without RAG."""

    def __init__(self, library: str = config.DEFAULT_LIBRARY, libraries_dir: Path = config.LIBRARIES_DIR,
                 embedder: Embedder | None = None) -> None:
        self.library = library
        self.folder = Path(libraries_dir) / library
        self._embedder = embedder
        self._index: VectorIndex | None = None
        self._lock = threading.Lock()

    # ---- state
    @property
    def built(self) -> bool:
        return VectorIndex.exists(self.folder)

    @property
    def loaded(self) -> bool:
        return self._index is not None

    def status(self) -> dict:
        manifest = self._index.manifest if self._index else self._read_manifest()
        return {
            "library": self.library,
            "built": self.built,
            "loaded": self.loaded,
            "dependenciesInstalled": self._embedder is not None or dependencies_installed(),
            "passages": manifest.get("passages") if manifest else None,
            "builtOn": manifest.get("built_on") if manifest else None,
            "sources": manifest.get("sources", []) if manifest else [],
        }

    def _read_manifest(self) -> dict | None:
        import json

        path = self.folder / config.MANIFEST_FILE
        return json.loads(path.read_text(encoding="utf-8")) if path.exists() else None

    def _ensure_loaded(self) -> VectorIndex:
        if self._index is None:
            with self._lock:
                if self._index is None:
                    if self._embedder is None and not dependencies_installed():
                        raise RetrievalUnavailable("RAG dependencies are not installed (pip install -r requirements-rag.txt).")
                    if not self.built:
                        raise RetrievalUnavailable(f"The '{self.library}' library is not built. Run training/build_rag_index.py.")
                    started = time.time()
                    self._index = VectorIndex.load(self.folder)
                    if self._embedder is None:
                        self._embedder = MedCPTEmbedder()
                    logger.info("RAG library '%s' loaded: %d passages in %.1f s", self.library, len(self._index), time.time() - started)
        return self._index

    # ---- search
    @staticmethod
    def normalise(query: str) -> str:
        query = " ".join(str(query or "").split())
        if not config.QUERY_MIN_CHARS <= len(query) <= config.QUERY_MAX_CHARS:
            raise ValueError(f"The question must be {config.QUERY_MIN_CHARS} to {config.QUERY_MAX_CHARS} characters.")
        return query

    def candidates(self, query: str, n: int = config.CANDIDATES_RETRIEVED,
                   max_per_document: int = config.MAX_PASSAGES_PER_DOCUMENT) -> list[SearchHit]:
        """The n closest passages, keeping at most max_per_document from any one document (chapter or article),
        so the next stage sees several sources rather than five chunks of the same chapter."""
        query = self.normalise(query)
        index = self._ensure_loaded()
        hits = index.search(self._embedder.embed_queries([query]), n)[0]
        kept, per_document = [], {}
        for hit in hits:
            key = (hit.passage.source, hit.passage.source_id)
            if per_document.get(key, 0) < max_per_document:
                per_document[key] = per_document.get(key, 0) + 1
                kept.append(hit)
        return kept

    def search(self, query: str, k: int = config.DEFAULT_TOP_K) -> dict:
        """Plain retrieval (Phase 1), kept unchanged as the baseline the corrective pipeline is compared with."""
        query = self.normalise(query)
        k = max(1, min(int(k), config.MAX_TOP_K))
        index = self._ensure_loaded()
        started = time.perf_counter()
        vector = self._embedder.embed_queries([query])
        embedded = time.perf_counter()
        hits = index.search(vector, k)[0]
        done = time.perf_counter()
        return {
            "query": query,
            "library": self.library,
            "hits": [
                {"rank": h.rank, "score": round(h.score, 4), "id": h.passage.id, "source": h.passage.source,
                 "sourceId": h.passage.source_id, "title": h.passage.title, "section": h.passage.section,
                 "text": h.passage.text, "url": h.passage.url, "year": h.passage.year}
                for h in hits
            ],
            "timing": {"embedMs": round((embedded - started) * 1000, 1), "searchMs": round((done - embedded) * 1000, 1),
                       "totalMs": round((done - started) * 1000, 1)},
        }
