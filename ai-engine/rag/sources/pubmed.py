"""PubMed abstracts through NCBI E-utilities (esearch for ids, efetch for the abstracts).

Used in Phase 1 to build a small sample library, and in Phase 3 as the live "corrective" fallback when the local
library has nothing good enough. Only search words are sent to NCBI, never patient data. Calls are spaced to
NCBI's limit (3 a second, 10 with NCBI_API_KEY).
"""
from __future__ import annotations

import json
import os
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from typing import Callable, Iterable, Iterator

from ..chunking import chunk_text
from ..passages import Passage

EUTILS = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils"
TOOL_NAME = "medpilot-ai"
TIMEOUT_SECONDS = 20
EFETCH_BATCH = 100


def _urllib_get(url: str) -> str:
    with urllib.request.urlopen(url, timeout=TIMEOUT_SECONDS) as response:  # noqa: S310 (fixed https host)
        return response.read().decode("utf-8")


class PubMedClient:
    def __init__(self, api_key: str | None = None, fetch: Callable[[str], str] = _urllib_get) -> None:
        self.api_key = api_key if api_key is not None else os.environ.get("NCBI_API_KEY")
        self.spacing = 0.11 if self.api_key else 0.35
        self.fetch = fetch  # injectable, so tests never touch the network
        self._next = 0.0

    def _get(self, endpoint: str, params: dict) -> str:
        wait = self._next - time.monotonic()
        if wait > 0:
            time.sleep(wait)
        self._next = time.monotonic() + self.spacing
        query = {"tool": TOOL_NAME, **params}
        if self.api_key:
            query["api_key"] = self.api_key
        return self.fetch(f"{EUTILS}/{endpoint}?{urllib.parse.urlencode(query)}")

    def search_ids(self, term: str, limit: int = 50) -> list[str]:
        body = json.loads(self._get("esearch.fcgi", {"db": "pubmed", "term": term, "retmax": str(limit),
                                                     "retmode": "json", "sort": "relevance"}))
        ids = body.get("esearchresult", {}).get("idlist", [])
        return [str(i) for i in ids if str(i).isdigit()]

    def fetch_articles(self, pmids: list[str]) -> list[dict]:
        articles: list[dict] = []
        for start in range(0, len(pmids), EFETCH_BATCH):
            batch = pmids[start:start + EFETCH_BATCH]
            articles.extend(parse_efetch(self._get("efetch.fcgi", {"db": "pubmed", "id": ",".join(batch), "retmode": "xml"})))
        return articles


def _text(element: ET.Element | None) -> str:
    """All text inside an element, including nested markup such as <i> or <sup>."""
    return " ".join("".join(element.itertext()).split()) if element is not None else ""


def parse_efetch(xml: str) -> list[dict]:
    """PubmedArticle records with an abstract; articles without one are skipped (nothing to retrieve)."""
    root = ET.fromstring(xml)
    articles = []
    for record in root.iter("PubmedArticle"):
        pmid = _text(record.find(".//MedlineCitation/PMID"))
        article = record.find(".//MedlineCitation/Article")
        if not pmid or article is None:
            continue
        parts = []
        for block in article.findall("./Abstract/AbstractText"):
            body = _text(block)
            if body:
                label = block.get("Label")
                parts.append(f"{label.title()}: {body}" if label else body)
        abstract = " ".join(parts)
        if not abstract:
            continue
        year_text = _text(article.find("./Journal/JournalIssue/PubDate/Year")) or _text(
            article.find("./Journal/JournalIssue/PubDate/MedlineDate"))[:4]
        articles.append({
            "pmid": pmid,
            "title": _text(article.find("./ArticleTitle")),
            "abstract": abstract,
            "journal": _text(article.find("./Journal/Title")),
            "year": int(year_text) if year_text.isdigit() else None,
        })
    return articles


def articles_to_passages(articles: Iterable[dict]) -> Iterator[Passage]:
    for article in articles:
        for i, chunk in enumerate(chunk_text(article["abstract"])):
            yield Passage(
                id=f"pubmed:{article['pmid']}#{i}",
                source="pubmed",
                source_id=article["pmid"],
                title=article["title"],
                text=chunk,
                url=f"https://pubmed.ncbi.nlm.nih.gov/{article['pmid']}/",
                section="Abstract",
                year=article["year"],
                meta={"journal": article["journal"]},
            )
