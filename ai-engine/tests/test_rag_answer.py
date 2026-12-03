"""Literature RAG, Phase 4: numbered sources, the extractive answer, sentence verification and the endpoints.

A rule-based grader and a scripted NLI model stand in for the MedCPT cross-encoder and the DeBERTa NLI model,
so these tests never download a model or touch the network.
"""
import pytest
from fastapi.testclient import TestClient

from rag import config
from rag.answer import build_answer, extractive_summary, number_sources
from rag.verify import CONTRADICTED, SUPPORTED, UNCITED, UNSUPPORTED, missing_numbers, numbers_in, verify_claims


class KeywordGrader:
    """Scores text by how many of the question's key words it contains (x5), so 'amoxicillin 10 days' sentences win."""

    def __init__(self, words):
        self.words = words

    def score(self, query, passages):
        return [5.0 * sum(w in p.text.lower() for w in self.words) - 1 for p in passages]


class ScriptedNLI:
    """Entailment when every word of the hypothesis (ignoring short ones) is in the premise; contradiction when the
    hypothesis contains 'never'. Records the pairs it was asked about."""

    def __init__(self):
        self.pairs = []

    def predict(self, pairs):
        self.pairs.extend(pairs)
        out = []
        for premise, hypothesis in pairs:
            words = [w.strip(".,").lower() for w in hypothesis.split() if len(w.strip(".,")) > 3]
            entailed = all(w in premise.lower() for w in words)
            out.append({"entailment": 0.95 if entailed else 0.1, "contradiction": 0.9 if "never" in hypothesis else 0.05})
        return out


AOM_1 = ("When a bacterial etiology is suspected, the antibiotic of choice is high-dose amoxicillin orally for 10 days. "
         "Amoxicillin has good efficacy in the treatment of AOM due to its high concentration in the middle ear. "
         "Pain can be controlled with acetaminophen.")
AOM_2 = ("In cases of penicillin allergy, the AAP recommends a single dose of azithromycin (10 mg/kg). "
         "Amoxicillin has good efficacy in the treatment of AOM due to its very high concentration in the middle ear.")


def retrieval(answerable=True, grade="relevant"):
    doc = lambda n, sid, passages, g=grade, origin="library": {
        "source": "statpearls" if origin == "library" else "pubmed", "sourceId": sid, "title": f"Doc {sid}",
        "url": f"https://example.org/{sid}", "year": 2025, "origin": origin, "authors": "A Khan", "journal": None,
        "licence": "CC BY-NC-ND 4.0", "bestScore": 14.0, "grade": g,
        "passages": [{"id": f"{sid}#{i}", "section": "Treatment", "text": t, "score": 14.0, "grade": g,
                      "retrievalScore": 60.0} for i, t in enumerate(passages)]}
    return {
        "query": "amoxicillin dose otitis media", "library": "statpearls", "action": "correct", "answerable": answerable,
        "recentEvidenceRequested": False, "reason": "The library answers the question (best relevance 14.0).",
        "thresholds": {"relevant": 8.0, "keep": 3.0}, "pubmed": {"used": False, "searches": [], "articles": 0, "error": None},
        "timing": {"totalMs": 1.0},
        "documents": [doc(1, "aom", [AOM_1]), doc(2, "allergy", [AOM_2]), doc(3, "pm1", ["Unrelated partial text here today."], "partial", "pubmed")],
    }


# ---------------------------------------------------------------- sources and the extractive answer

def test_sources_are_numbered_in_order_with_citation_details():
    sources = number_sources(retrieval())
    assert [s["n"] for s in sources] == [1, 2, 3]
    assert sources[0]["licence"] == "CC BY-NC-ND 4.0" and sources[0]["passages"][0]["id"] == "aom#0"


def test_extractive_summary_quotes_the_best_sentences_with_citations():
    summary = extractive_summary("amoxicillin dose", number_sources(retrieval()), KeywordGrader(["amoxicillin", "days", "azithromycin"]))
    texts = [s["text"] for s in summary]
    assert texts[0].startswith("When a bacterial etiology is suspected") and summary[0]["citations"] == [1]
    assert any("azithromycin" in t for t in texts)
    # every sentence is a verbatim quote of its cited source
    sources = {s["n"]: " ".join(p["text"] for p in s["passages"]) for s in number_sources(retrieval())}
    assert all(s["text"] in sources[s["citations"][0]] and s["verification"]["status"] == "quoted" for s in summary)


def test_extractive_summary_skips_near_duplicate_sentences_and_partial_sources():
    summary = extractive_summary("amoxicillin", number_sources(retrieval()), KeywordGrader(["amoxicillin", "efficacy"]))
    assert sum("good efficacy" in s["text"] for s in summary) == 1  # the same sentence appears in both sources
    assert all(s["citations"] != [3] for s in summary)  # the partial PubMed source is never quoted


def test_sentences_below_the_minimum_score_are_left_out():
    summary = extractive_summary("unrelated", number_sources(retrieval()), KeywordGrader(["zzz"]))
    assert summary == []


def test_answer_declines_when_retrieval_found_nothing_relevant():
    answer = build_answer("q", retrieval(answerable=False), KeywordGrader(["amoxicillin"]))
    assert answer["status"] == "declined" and answer["summary"] == [] and "does not answer" in answer["message"]
    assert len(answer["sources"]) == 3  # still listed, as related reading


def test_answer_has_mode_sources_retrieval_and_disclaimer():
    answer = build_answer("q", retrieval(), KeywordGrader(["amoxicillin", "days"]))
    assert answer["status"] == "answered" and answer["mode"] == "extractive"
    assert answer["retrieval"]["action"] == "correct" and "not a recommendation" in answer["disclaimer"]


# ---------------------------------------------------------------- numbers

def test_numbers_are_read_from_digits_words_and_thousands():
    assert numbers_in("Give 10 mg/kg for three days, 0.5 g, or 1,000 units") == {"10", "3", "0.5", "1000"}


def test_a_wrong_dose_or_duration_is_caught_and_citation_markers_are_ignored():
    assert missing_numbers("Amoxicillin for 10 days [1].", [AOM_1]) == []
    assert missing_numbers("Amoxicillin for 5 days [1].", [AOM_1]) == ["5"]
    assert missing_numbers("Azithromycin 30 mg/kg once [2].", [AOM_2]) == ["30"]


# ---------------------------------------------------------------- verification

SOURCES = [{"n": 1, "passages": [{"id": "aom#0", "text": AOM_1}]}, {"n": 2, "passages": [{"id": "allergy#0", "text": AOM_2}]}]


def test_each_claim_gets_a_verdict():
    claims = [
        {"text": "High-dose amoxicillin orally for 10 days is the antibiotic of choice.", "citations": [1]},
        {"text": "Amoxicillin orally for 7 days is the antibiotic of choice.", "citations": [1]},
        {"text": "Amoxicillin should never be used in otitis.", "citations": [1]},
        {"text": "Tympanostomy tubes help recurrent infections.", "citations": [1, 2]},
        {"text": "Azithromycin is an option in penicillin allergy.", "citations": [9]},
    ]
    verdicts = verify_claims(claims, SOURCES, ScriptedNLI())
    assert [v["status"] for v in verdicts] == [SUPPORTED, UNSUPPORTED, CONTRADICTED, UNSUPPORTED, UNCITED]
    assert verdicts[0]["bestPassage"] == "aom#0" and verdicts[1]["missingNumbers"] == ["7"]
    assert "7" in verdicts[1]["detail"]


def test_a_claim_is_checked_only_against_the_sources_it_cites():
    nli = ScriptedNLI()
    verdict = verify_claims([{"text": "A single dose of azithromycin in penicillin allergy.", "citations": [1]}], SOURCES, nli)[0]
    assert verdict["status"] == UNSUPPORTED  # it is in source 2, but the sentence cites source 1
    assert {premise for premise, _ in nli.pairs} == {AOM_1}


def test_a_number_must_be_in_the_supporting_passage_not_elsewhere_in_the_source():
    sources = [{"n": 1, "passages": [{"id": "a#0", "text": "Amoxicillin orally for 10 days is the choice."},
                                     {"id": "a#1", "text": "Pain improves within 5 hours."}]}]

    class EntailsFirstOnly:
        def predict(self, pairs):
            return [{"entailment": 0.97 if "Amoxicillin" in p else 0.01, "contradiction": 0.0} for p, _ in pairs]

    verdict = verify_claims([{"text": "Amoxicillin orally for 5 days is the choice.", "citations": [1]}], sources, EntailsFirstOnly())[0]
    assert verdict["status"] == UNSUPPORTED and verdict["missingNumbers"] == ["5"]


def test_questions_are_never_quoted_as_answers():
    r = retrieval()
    r["documents"][0]["passages"][0]["text"] = "What is the amoxicillin dose?What are the days? " + AOM_1
    summary = extractive_summary("amoxicillin", number_sources(r), KeywordGrader(["amoxicillin", "days"]))
    assert all("?" not in s["text"] for s in summary)


def test_one_supporting_passage_among_several_cited_is_enough():
    verdict = verify_claims([{"text": "A single dose of azithromycin in penicillin allergy.", "citations": [1, 2]}], SOURCES, ScriptedNLI())[0]
    assert verdict["status"] == SUPPORTED and verdict["bestPassage"] == "allergy#0"


# ---------------------------------------------------------------- endpoints

@pytest.fixture()
def client(tmp_path):
    import app as service
    from diagnosis_engine.predict import DiagnosisEngine
    from risk_engine.predict import RiskEngine

    class FakeCorrective:
        grader = KeywordGrader(["amoxicillin", "days"])

        def retrieve(self, query, k, allow_external=True):
            return retrieval()

    service.app.state.engine = RiskEngine(tmp_path / "none")
    service.app.state.diagnosis = DiagnosisEngine(tmp_path / "none")
    service.app.state.corrective = FakeCorrective()
    nli = ScriptedNLI()
    nli.model_name = "scripted"
    service.app.state.nli = nli
    yield TestClient(service.app)
    del service.app.state.corrective, service.app.state.nli


def test_api_answer_returns_a_cited_summary(client):
    body = client.post("/rag/answer", json={"query": "amoxicillin dose for otitis media"}).json()
    assert body["status"] == "answered" and body["summary"][0]["citations"] == [1]
    assert body["sources"][0]["n"] == 1


def test_api_verify_returns_verdicts_and_validates(client):
    body = client.post("/rag/verify", json={
        "claims": [{"text": "Amoxicillin orally for 10 days.", "citations": [1]}],
        "sources": [{"n": 1, "passages": [{"id": "aom#0", "text": AOM_1}]}]}).json()
    assert body["verdicts"][0]["status"] == SUPPORTED and body["model"] == "scripted"
    assert client.post("/rag/verify", json={"claims": [], "sources": []}).status_code == 422
    too_many = [{"text": "x", "citations": [1]}] * (config.MAX_CLAIMS + 1)
    assert client.post("/rag/verify", json={"claims": too_many, "sources": []}).status_code == 422
