"""Phase 6 contract tests. No weights, network, SDK calls, or benchmark downloads."""
import json
from pathlib import Path

import pytest

from rag import evaluation as ev
from rag.corrective import CorrectiveRetriever
from rag.index import SearchHit
from rag.passages import Passage
from training import evaluate_rag as cli


class FakeRetriever:
    library = "test"
    normalise = staticmethod(str.strip)

    def _read_manifest(self):
        return {"passages": 1}

    def candidates(self, query):
        return [SearchHit(rank=1, score=42, passage=Passage("chapter#0", "statpearls", "ch", "Chapter", "Verbatim text."))]

    def search(self, query, k):
        return {"hits": [{"score": 42, "id": "chapter#0", "source": "statpearls", "sourceId": "ch",
                          "title": "Chapter", "text": "Verbatim text."}], "timing": {"totalMs": 1}}


class FakeGrader:
    def score(self, query, passages):
        return [9.0] * len(passages)


def questions():
    return [ev.normalise("pubmedqa", {"pubid": i, "question": f"Question number {i}?",
            "context": "SECRET DATASET CONTEXT", "long_answer": "EXCLUDED", "final_decision": "yes"}, i)
            for i in range(8)]


def test_stable_subset_and_prompt():
    qs = questions()
    assert ev.subset(qs, 5) == ev.subset(list(reversed(qs)), 8)[:5]
    assert ev.subset(qs, 5, 7) != ev.subset(qs, 5)
    row = ev.retrieve(qs[0], "plain", 5, FakeRetriever(), None)
    prompt = ev.build_prompt(qs[0], row)
    assert "[1] Chapter\nVerbatim text." in prompt
    assert "SECRET DATASET CONTEXT" not in prompt and "EXCLUDED" not in prompt
    options = dict(A="ALPHA", B="BETA", C="GAMMA", D="DELTA")
    q = ev.normalise("medqa", dict(question="Which is correct?", options=options, answer_idx="C"), 1)
    row = ev.retrieve(q, "plain", 5, FakeRetriever(), None)
    assert row["query"] == q["question"] and "C. GAMMA" in ev.build_prompt(q, row)


def test_gold_pmid_filtered_before_fetch_and_after_retrieval(monkeypatch):
    client = cli.BenchmarkPubMed()
    client.target = "123"
    monkeypatch.setattr(cli.PubMedClient, "fetch_articles", lambda self, ids: ids)
    assert client.fetch_articles(["123", "456"]) == ["456"]
    assert client.hit
    docs = [dict(source="pubmed", sourceId="123"), dict(source="pubmed", sourceId="12"),
            dict(source="statpearls", sourceId="123")]
    assert ev.remove_gold(docs, "123") == docs[1:]


def test_corrective_decline_and_gold_hit():
    class GoldOnly:
        def retrieve(self, query, k, allow_external):
            return dict(documents=[dict(source="pubmed", sourceId="0", passages=[])], action="ambiguous",
                        graded={"library": [], "pubmed": []}, pubmed={"used": True}, timing={"totalMs": 10})
    q = questions()[0]
    row = ev.retrieve(q, "pubmed", 5, None, GoldOnly())
    assert row["declined"] and row["gold_hit"] and not row["passages"]
    real_logic = CorrectiveRetriever(FakeRetriever(), grader=FakeGrader())
    row = ev.retrieve(q, "library", 5, None, real_logic)
    assert not row["declined"] and row["best"] == 9
    assert row["passages"][0]["text"] == "Verbatim text."


def test_answer_validation():
    labels = ev.LABELS["pubmedqa"]
    valid = dict(label="maybe", citations=[1], rationale="Supported by the passage.")
    assert ev.parse_answer(json.dumps(valid), labels, 1) == valid
    for bad in ("?", "[]", "{}", json.dumps({**valid, "label": "A"}),
                json.dumps({**valid, "citations": [2]}), json.dumps({**valid, "citations": [True]}),
                json.dumps({**valid, "rationale": ""})):
        with pytest.raises(ValueError):
            ev.parse_answer(bad, labels, 1)


def test_metrics():
    gold, pred = ["yes", "yes", "no", "maybe"], ["yes", "no", "no", "no"]
    assert ev.accuracy(gold, pred) == .5
    assert ev.macro_f1(gold, pred, ev.LABELS["pubmedqa"]) == pytest.approx((2/3 + .5)/3)
    assert ev.bootstrap_ci(["yes"]*5, ["yes"]*5) == [1, 1]
    assert ev.mcnemar(1, 9) == pytest.approx(22/1024)
    assert ev.mcnemar(0, 0) == 1


def test_cache_resume_torn_tail(tmp_path):
    path = tmp_path / "rows.jsonl"
    qs = questions()
    ev.resume(path, qs[:3], lambda q: {"id": q["id"]})
    with path.open("ab") as f:
        f.write(b'{"id":"partial')
    calls = []
    def compute(q):
        calls.append(q["id"])
        return {"id": q["id"]}
    assert len(ev.resume(path, qs, compute)) == 8
    assert calls == [q["id"] for q in qs[3:]]


def test_cost_guard_and_end_to_end(monkeypatch, tmp_path):
    for flags in (["--run-reader"], ["--yes-spend"], ["--run-reader", "--dry-run", "--yes-spend"]):
        with pytest.raises(SystemExit):
            cli.arguments(flags)
    monkeypatch.setattr(cli, "Retriever", lambda name: FakeRetriever())
    monkeypatch.setattr(cli.ev, "load_dataset", lambda *args: questions())
    flags = ["--dataset", "pubmedqa", "--limit", "2", "--conditions", "none", "plain"]
    def forbidden(model):
        pytest.fail("Reader created during dry run")
    args = cli.arguments(flags)
    dry = cli.run(args, tmp_path, forbidden)
    assert dry["reader_budget_before_run"]["calls"] == 4
    assert dry["datasets"]["pubmedqa"]["plain"]["accuracy"] is None
    seen = []
    def fake_reader(model):
        def read(q, row, dataset):
            seen.append(q["id"])
            return dict(id=q["id"], model=model, declined=False, label="yes", citations=[], rationale="Example.")
        return read
    result = cli.run(cli.arguments(flags + ["--run-reader", "--yes-spend"]), tmp_path, fake_reader)
    assert result["datasets"]["pubmedqa"]["none"]["accuracy"] == 1
    cli.run(cli.arguments(flags + ["--run-reader", "--yes-spend"]), tmp_path, fake_reader)
    assert len(seen) == 4
