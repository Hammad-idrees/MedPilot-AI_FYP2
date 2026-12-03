"""Literature RAG, Phase 1: chunking, passages, the FAISS index, the retriever, the PubMed parser and the API.

A small bag-of-words embedder stands in for MedCPT, so these tests never download a model or touch the network.
"""
import hashlib
import re

import numpy as np
import pytest
from fastapi.testclient import TestClient

from rag import config
from rag.chunking import chunk_text, split_sentences
from rag.passages import Passage, PassageStore, read_passages, write_passages
from rag.retriever import RetrievalUnavailable, Retriever
from rag.sources.pubmed import PubMedClient, articles_to_passages, parse_efetch

faiss = pytest.importorskip("faiss")
from rag.index import VectorIndex  # noqa: E402  (needs faiss)


class FakeEmbedder:
    """Hashed bag of words, L2-normalised: texts sharing words score higher. Deterministic."""

    dim = 64

    def _vector(self, text: str) -> np.ndarray:
        v = np.zeros(self.dim, dtype=np.float32)
        for word in re.findall(r"[a-z]+", text.lower()):
            v[int(hashlib.md5(word.encode()).hexdigest(), 16) % self.dim] += 1.0
        norm = np.linalg.norm(v)
        return v / norm if norm else v

    def embed_queries(self, queries):
        return np.vstack([self._vector(q) for q in queries]).astype(np.float32)

    def embed_passages(self, pairs):
        return np.vstack([self._vector(f"{t} {x}") for t, x in pairs]).astype(np.float32)


PASSAGES = [
    Passage("a#0", "test", "a", "Dengue fluids", "Crystalloid fluids are given to dengue patients with warning signs."),
    Passage("b#0", "test", "b", "Malaria treatment", "Artemisinin combination therapy treats uncomplicated falciparum malaria."),
    Passage("c#0", "test", "c", "Pneumonia antibiotics", "Community acquired pneumonia antibiotics for five days are usually enough."),
    Passage("d#0", "test", "d", "H pylori", "Helicobacter pylori eradication uses a proton pump inhibitor with two antibiotics."),
]


@pytest.fixture()
def library_dir(tmp_path):
    VectorIndex.build(PASSAGES, FakeEmbedder(), "unit", log=lambda *_: None).save(tmp_path / "unit")
    return tmp_path


# ---------------------------------------------------------------- chunking

def test_split_sentences_keeps_abbreviations_inside_a_sentence():
    text = "Fever is common, e.g. Dengue and malaria. Rash appears later (Fig. 2). Treatment is supportive."
    assert split_sentences(text) == ["Fever is common, e.g. Dengue and malaria.", "Rash appears later (Fig. 2).",
                                     "Treatment is supportive."]


def test_short_text_is_one_chunk():
    assert chunk_text("One short sentence about fever.", min_words=1) == ["One short sentence about fever."]


def test_long_text_is_split_at_sentences_with_overlap():
    sentences = [f"Sentence number {i} talks about clinical findings in detail." for i in range(60)]
    chunks = chunk_text(" ".join(sentences), max_words=80, overlap=1, min_words=5)
    assert len(chunks) > 1
    assert all(len(c.split()) <= 80 for c in chunks)
    # consecutive chunks share exactly the carried-over sentence
    for first, second in zip(chunks, chunks[1:]):
        assert split_sentences(first)[-1] == split_sentences(second)[0]
    # nothing is lost
    assert {s for c in chunks for s in split_sentences(c)} == set(sentences)


def test_a_short_tail_is_merged_not_kept_as_a_fragment():
    text = " ".join(["This sentence has exactly eight words in it."] * 4 + ["Tiny end."])
    chunks = chunk_text(text, max_words=33, overlap=1, min_words=5)
    assert chunks[-1].endswith("Tiny end.")
    assert all(len(c.split()) >= 5 for c in chunks)


def test_one_overlong_sentence_is_split_by_words():
    chunks = chunk_text(" ".join(["word"] * 250), max_words=100, overlap=0, min_words=5)
    assert [len(c.split()) for c in chunks] == [100, 100, 50]


# ---------------------------------------------------------------- passages

def test_passages_round_trip_through_jsonl(tmp_path):
    path = tmp_path / "p.jsonl"
    assert write_passages(path, PASSAGES) == len(PASSAGES)
    assert list(read_passages(path)) == PASSAGES


def test_passage_ids_must_be_unique():
    with pytest.raises(ValueError):
        PassageStore([PASSAGES[0], PASSAGES[0]])


# ---------------------------------------------------------------- index

def test_index_finds_the_matching_passage_and_survives_save_and_load(library_dir):
    index = VectorIndex.load(library_dir / "unit")
    assert len(index) == len(PASSAGES)
    assert index.manifest["name"] == "unit" and index.manifest["passages"] == 4
    hits = index.search(FakeEmbedder().embed_queries(["malaria artemisinin treatment"]), k=2)[0]
    assert hits[0].passage.id == "b#0" and hits[0].rank == 1
    assert hits[0].score >= hits[1].score


def test_k_larger_than_the_library_returns_every_passage(library_dir):
    index = VectorIndex.load(library_dir / "unit")
    assert len(index.search(FakeEmbedder().embed_queries(["fever"]), k=50)[0]) == len(PASSAGES)


def test_building_without_passages_is_refused():
    with pytest.raises(ValueError):
        VectorIndex.build([], FakeEmbedder(), "empty", log=lambda *_: None)


# ---------------------------------------------------------------- retriever

def test_retriever_returns_ranked_hits_with_sources_and_timing(library_dir):
    retriever = Retriever("unit", library_dir, embedder=FakeEmbedder())
    assert retriever.built and not retriever.loaded
    result = retriever.search("  helicobacter pylori   eradication antibiotics ", k=3)
    assert retriever.loaded
    assert result["query"] == "helicobacter pylori eradication antibiotics"
    assert [h["rank"] for h in result["hits"]] == [1, 2, 3]
    assert result["hits"][0]["id"] == "d#0"
    assert {"embedMs", "searchMs", "totalMs"} <= set(result["timing"])


def test_retriever_rejects_too_short_questions(library_dir):
    with pytest.raises(ValueError):
        Retriever("unit", library_dir, embedder=FakeEmbedder()).search("ab")


def test_retriever_reports_a_missing_library(tmp_path):
    retriever = Retriever("missing", tmp_path, embedder=FakeEmbedder())
    assert retriever.status()["built"] is False
    with pytest.raises(RetrievalUnavailable):
        retriever.search("dengue fluids")


# ---------------------------------------------------------------- PubMed source

EFETCH_XML = """<?xml version="1.0"?>
<PubmedArticleSet>
  <PubmedArticle><MedlineCitation><PMID>111</PMID><Article>
    <Journal><Title>Lancet</Title><JournalIssue><PubDate><Year>2021</Year></PubDate></JournalIssue></Journal>
    <ArticleTitle>Fluids in <i>dengue</i></ArticleTitle>
    <Abstract><AbstractText Label="BACKGROUND">Dengue is common.</AbstractText>
              <AbstractText Label="RESULTS">Crystalloids worked.</AbstractText></Abstract>
  </Article></MedlineCitation></PubmedArticle>
  <PubmedArticle><MedlineCitation><PMID>222</PMID><Article>
    <Journal><Title>BMJ</Title><JournalIssue><PubDate><MedlineDate>2019 Jan-Feb</MedlineDate></PubDate></JournalIssue></Journal>
    <ArticleTitle>No abstract here</ArticleTitle>
  </Article></MedlineCitation></PubmedArticle>
</PubmedArticleSet>"""


def test_efetch_parser_reads_labelled_abstracts_and_skips_articles_without_one():
    articles = parse_efetch(EFETCH_XML)
    assert articles == [{"pmid": "111", "title": "Fluids in dengue", "journal": "Lancet", "year": 2021,
                         "abstract": "Background: Dengue is common. Results: Crystalloids worked."}]


def test_articles_become_passages_with_a_pubmed_link():
    passage = next(articles_to_passages(parse_efetch(EFETCH_XML)))
    assert passage.id == "pubmed:111#0" and passage.source == "pubmed"
    assert passage.url == "https://pubmed.ncbi.nlm.nih.gov/111/"
    assert passage.meta == {"journal": "Lancet"}


def test_pubmed_client_sends_only_the_search_words_and_tool_name():
    calls = []

    def fake_fetch(url):
        calls.append(url)
        return '{"esearchresult": {"idlist": ["123", "x9", "456"]}}'

    client = PubMedClient(api_key="", fetch=fake_fetch)
    assert client.search_ids("dengue fluids", 5) == ["123", "456"]
    assert "term=dengue+fluids" in calls[0] and "tool=medpilot-ai" in calls[0]
    assert "email" not in calls[0] and "api_key" not in calls[0]


# ---------------------------------------------------------------- API

@pytest.fixture()
def client(library_dir, tmp_path):
    import app as service
    from diagnosis_engine.predict import DiagnosisEngine
    from risk_engine.predict import RiskEngine

    # empty engines: these tests are about retrieval, so no risk or diagnosis model needs training
    service.app.state.engine = RiskEngine(tmp_path / "none")
    service.app.state.diagnosis = DiagnosisEngine(tmp_path / "none")
    service.app.state.rag = Retriever("unit", library_dir, embedder=FakeEmbedder())
    yield TestClient(service.app)
    del service.app.state.rag


def test_api_search_returns_passages(client):
    body = client.post("/rag/search", json={"query": "dengue warning signs fluids", "k": 2}).json()
    assert body["hits"][0]["id"] == "a#0" and len(body["hits"]) == 2


def test_api_status_and_health_report_the_library(client):
    status = client.get("/rag/status").json()
    assert status["library"] == "unit" and status["built"] is True and status["passages"] == 4
    assert client.get("/health").json()["literatureRag"]["built"] is True


def test_api_validates_the_request(client):
    assert client.post("/rag/search", json={"query": "ab"}).status_code == 422
    assert client.post("/rag/search", json={"query": "dengue", "k": config.MAX_TOP_K + 1}).status_code == 422


def test_api_answers_503_when_the_library_is_not_built(client, tmp_path):
    import app as service

    service.app.state.rag = Retriever("missing", tmp_path, embedder=FakeEmbedder())
    assert client.post("/rag/search", json={"query": "dengue fluids"}).status_code == 503
