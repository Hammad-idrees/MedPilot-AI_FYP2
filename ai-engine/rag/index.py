"""A library on disk: the FAISS vector index, its passages and a manifest describing how it was built.

    models/rag/<library>/
        index.faiss      vectors, row i belongs to passage i
        passages.jsonl   the passages, in the same order
        manifest.json    library name, sources, models, counts, build date

Exact inner-product search (IndexFlatIP) is used: MedCPT scores are inner products, and at a few hundred
thousand passages exact search on a CPU still takes milliseconds, so there is no approximation error to explain.
"""
from __future__ import annotations

import json
import time
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Iterable

import numpy as np

from . import config
from .embedder import Embedder
from .passages import Passage, PassageStore, write_passages


def _faiss():
    import faiss  # imported lazily: optional dependency (requirements-rag.txt)

    return faiss


@dataclass
class SearchHit:
    passage: Passage
    score: float  # MedCPT inner product: higher is closer; only comparable within one query
    rank: int


class VectorIndex:
    def __init__(self, index, store: PassageStore, manifest: dict) -> None:
        if index.ntotal != len(store):
            raise ValueError(f"index has {index.ntotal} vectors but the library has {len(store)} passages")
        self.index = index
        self.store = store
        self.manifest = manifest

    def __len__(self) -> int:
        return len(self.store)

    # ---- building
    @classmethod
    def build(cls, passages: Iterable[Passage], embedder: Embedder, name: str, sources: list[dict] | None = None,
              log=print) -> "VectorIndex":
        passages = list(passages)
        if not passages:
            raise ValueError("cannot build an index without passages")
        started = time.time()
        index = _faiss().IndexFlatIP(embedder.dim)
        batch = 256
        for start in range(0, len(passages), batch):
            chunk = passages[start:start + batch]
            index.add(embedder.embed_passages([(p.title, p.text) for p in chunk]))
            log(f"  embedded {min(start + batch, len(passages))}/{len(passages)} passages")
        manifest = {
            "name": name,
            "built_on": date.today().isoformat(),
            "passages": len(passages),
            "dimension": embedder.dim,
            "index_type": "IndexFlatIP (exact inner product)",
            "query_encoder": getattr(embedder, "query_model_name", type(embedder).__name__),
            "article_encoder": getattr(embedder, "article_model_name", type(embedder).__name__),
            "sources": sources or [],
            "build_seconds": round(time.time() - started, 1),
        }
        return cls(index, PassageStore(passages), manifest)

    # ---- persistence
    def save(self, folder: Path) -> None:
        folder.mkdir(parents=True, exist_ok=True)
        _faiss().write_index(self.index, str(folder / config.INDEX_FILE))
        write_passages(folder / config.PASSAGES_FILE, self.store)
        (folder / config.MANIFEST_FILE).write_text(json.dumps(self.manifest, indent=2), encoding="utf-8")

    @classmethod
    def load(cls, folder: Path) -> "VectorIndex":
        index = _faiss().read_index(str(folder / config.INDEX_FILE))
        store = PassageStore.load(folder / config.PASSAGES_FILE)
        manifest = json.loads((folder / config.MANIFEST_FILE).read_text(encoding="utf-8"))
        return cls(index, store, manifest)

    @staticmethod
    def exists(folder: Path) -> bool:
        return all((folder / f).exists() for f in (config.INDEX_FILE, config.PASSAGES_FILE, config.MANIFEST_FILE))

    # ---- search
    def search(self, query_vectors: np.ndarray, k: int) -> list[list[SearchHit]]:
        k = max(1, min(k, len(self)))
        scores, rows = self.index.search(np.ascontiguousarray(query_vectors, dtype=np.float32), k)
        return [
            [SearchHit(self.store[int(row)], float(score), rank + 1)
             for rank, (score, row) in enumerate(zip(score_row, row_row)) if row >= 0]
            for score_row, row_row in zip(scores, rows)
        ]
