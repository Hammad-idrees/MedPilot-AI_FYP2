"""A passage is the unit the retriever finds and the answer cites: a short piece of text with where it came from."""
from __future__ import annotations

import json
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Iterable, Iterator


@dataclass(frozen=True)
class Passage:
    id: str                 # unique inside a library, e.g. "pubmed:12345678#0"
    source: str             # "pubmed", "statpearls", "who", ...
    source_id: str          # the identifier in that source (PMID, NBK id, ...)
    title: str
    text: str
    url: str | None = None
    section: str | None = None
    year: int | None = None
    meta: dict = field(default_factory=dict)  # anything source-specific (journal, licence, ...)

    def to_dict(self) -> dict:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict) -> "Passage":
        known = {k: data[k] for k in cls.__dataclass_fields__ if k in data}
        return cls(**known)


def write_passages(path: Path, passages: Iterable[Passage]) -> int:
    """One JSON object per line, so a large library can be streamed rather than loaded in one piece."""
    path.parent.mkdir(parents=True, exist_ok=True)
    count = 0
    with path.open("w", encoding="utf-8", newline="\n") as handle:  # same bytes on Windows and Linux (Colab)
        for passage in passages:
            handle.write(json.dumps(passage.to_dict(), ensure_ascii=False) + "\n")
            count += 1
    return count


def read_passages(path: Path) -> Iterator[Passage]:
    with path.open(encoding="utf-8") as handle:
        for line in handle:
            if line.strip():
                yield Passage.from_dict(json.loads(line))


class PassageStore:
    """The passages of one library, addressed by their position in the FAISS index (row i = passage i)."""

    def __init__(self, passages: list[Passage]) -> None:
        ids = [p.id for p in passages]
        if len(set(ids)) != len(ids):
            raise ValueError("passage ids must be unique within a library")
        self._passages = passages

    @classmethod
    def load(cls, path: Path) -> "PassageStore":
        return cls(list(read_passages(path)))

    def __len__(self) -> int:
        return len(self._passages)

    def __getitem__(self, row: int) -> Passage:
        return self._passages[row]

    def __iter__(self) -> Iterator[Passage]:
        return iter(self._passages)
