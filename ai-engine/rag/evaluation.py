"""Offline benchmark records, reader inputs and paired statistics. No model loads on import."""
import hashlib
import json
import math
import random
from collections import Counter
from pathlib import Path

from . import config

CONDITIONS = ("none", "plain", "library", "pubmed")
LABELS = {"pubmedqa": ("yes", "no", "maybe"), "medqa": tuple("ABCD")}


def normalise(dataset, row, index):
    if dataset == "out_of_scope":
        return {"id": f"out-{index:03}", "question": row, "options": {}, "gold": None}
    if dataset == "pubmedqa":
        pmid = str(row["pubid"])
        record = dict(id=pmid, pmid=pmid, options={}, gold=row["final_decision"])
    else:
        options = row["options"]
        if set(options) != set(LABELS["medqa"]):
            raise ValueError("Expected four MedQA options")
        record = dict(id=f"medqa-{index:04}", options=options, gold=row["answer_idx"])
    if record["gold"] not in LABELS[dataset]:
        raise ValueError("Unexpected answer label")
    return {**record, "question": row["question"]}


def load_dataset(dataset, raw, out_file):
    if dataset == "out_of_scope":
        rows = json.loads(out_file.read_text(encoding="utf-8"))
    else:
        name = "pubmedqa.parquet" if dataset == "pubmedqa" else "medqa.jsonl"
        path = raw / name
        manifest = json.loads((raw / "source.json").read_text(encoding="utf-8"))
        if hashlib.sha256(path.read_bytes()).hexdigest() != manifest[name]["sha256"]:
            raise ValueError(f"Source checksum mismatch for {name}")
        if dataset == "pubmedqa":
            import pyarrow.parquet as pq
            rows = pq.read_table(path, columns=["pubid", "final_decision", "question"]).to_pylist()
        else:
            rows = [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()]
        if len(rows) != {"pubmedqa": 1000, "medqa": 1273}[dataset]:
            raise ValueError(f"Unexpected {dataset} split size")
    return [normalise(dataset, row, i) for i, row in enumerate(rows)]


def subset(records, limit, seed=42):
    ordered = sorted(records, key=lambda row: row["id"])
    if len({r["id"] for r in ordered}) != len(ordered):
        raise ValueError("Duplicate question ID")
    random.Random(seed).shuffle(ordered)
    return ordered[:limit]


def remove_gold(items, pmid):
    return [p for p in items if not (pmid and p["source"].lower() == "pubmed"
                                     and str(p["sourceId"]) == pmid)]


def retrieve(question, condition, k, retriever, corrective):
    # Same input for every retrieval arm, within the app's character limit.
    query = " ".join(question["question"].split())[:config.QUERY_MAX_CHARS]
    row = dict(id=question["id"], query=query, k=k, condition=condition, passages=[],
               decision=condition, best=None, pubmed_used=False, gold_hit=False,
               declined=False, latency_ms=0, pubmed={})
    if condition == "none":
        return row
    pmid = question.get("pmid")
    if condition == "plain":
        result = retriever.search(query, k)
        passages = remove_gold(result["hits"], pmid)
        return {**row, "passages": passages, "best": passages[0]["score"] if passages else None,
                "latency_ms": result["timing"]["totalMs"]}
    result = corrective.retrieve(query, k, allow_external=condition == "pubmed")
    docs = remove_gold(result["documents"], pmid)
    passages = [{**{key: val for key, val in doc.items() if key != "passages"}, **p}
                for doc in docs for p in doc["passages"]]
    info = result["pubmed"]
    return {**row, "passages": passages, "decision": result["action"],
            "best": max((p["score"] for p in passages), default=max(
                (p["score"] for p in result["graded"]["library"]), default=None)),
            "declined": not any(p["grade"] == "relevant" for p in passages),
            "pubmed_used": info["used"], "pubmed": info,
            "gold_hit": bool(pmid and (len(docs) != len(result["documents"]) or any(
                p["id"].startswith(f"pubmed:{pmid}#") for p in result["graded"]["pubmed"]))),
            "latency_ms": result["timing"]["totalMs"]}


def reader_passages(row):
    return [] if row["declined"] else row["passages"]


def build_prompt(question, row):
    options = question["options"]
    choices = "\n".join(f"{k}. {options[k]}" for k in sorted(options)) if options else "yes / no / maybe"
    sources = "\n\n".join(f"[{i}] {p['title']}\n{p['text']}" for i, p in enumerate(reader_passages(row), 1))
    return (f"Choose one answer, even when evidence is insufficient. Use the passages when relevant. "
            "Give a one-sentence rationale and list the numbers of passages actually used (empty if none)."
            f"\n\nQuestion: {question['question']}\nChoices: {choices}\nPassages:\n{sources or '(none)'}")


def answer_schema(labels):
    return {"type": "object", "additionalProperties": False, "required": ["label", "citations", "rationale"],
            "properties": {"label": {"type": "string", "enum": list(labels)},
                           "citations": {"type": "array", "items": {"type": "integer"}},
                           "rationale": {"type": "string"}}}


def parse_answer(raw, labels, count):
    data = json.loads(raw)
    if not isinstance(data, dict) or set(data) != {"label", "citations", "rationale"}:
        raise ValueError("Malformed reader response")
    if data["label"] not in labels or not isinstance(data["rationale"], str) or not data["rationale"].strip():
        raise ValueError("Invalid label or missing rationale")
    if not isinstance(data["citations"], list) or any(type(n) != int or not 1 <= n <= count for n in data["citations"]):
        raise ValueError("Invalid passage reference")
    return data


def accuracy(gold, predicted):
    return sum(a == b for a, b in zip(gold, predicted, strict=True)) / len(gold) if gold else None


def macro_f1(gold, predicted, labels):
    counts = Counter(zip(gold, predicted, strict=True))
    scores = []
    for label in labels:
        denominator = gold.count(label) + predicted.count(label)
        scores.append(2 * counts[label, label] / denominator if denominator else 0)
    return sum(scores) / len(scores)


def bootstrap_ci(gold, predicted):
    import numpy as np
    if not gold:
        return None
    correct = np.asarray([a == b for a, b in zip(gold, predicted, strict=True)])
    samples = np.random.default_rng(42).choice(correct, size=(1000, len(correct)), replace=True)
    return np.quantile(samples.mean(axis=1), [0.025, 0.975]).tolist()


def mcnemar(wins, losses):
    n = wins + losses
    return min(1.0, 2 * sum(math.comb(n, i) for i in range(min(wins, losses) + 1)) / 2**n)


def write_json(path, value):
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(value, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    tmp.replace(path)


def read_cache(path):
    """Repair a torn final append. A malformed completed line is a hard error."""
    rows = {}
    if path.exists():
        with path.open("rb+") as f:
            while True:
                start = f.tell()
                line = f.readline()
                if not line:
                    break
                if not line.endswith(b"\n"):
                    f.truncate(start)
                    break
                row = json.loads(line)
                if row["id"] in rows:
                    raise ValueError(f"Duplicate ID in {path}")
                rows[row["id"]] = row
    return rows


def resume(path, questions, compute, progress=None):
    rows = read_cache(path)
    with path.open("a", encoding="utf-8", newline="\n") as f:
        for question in questions:
            key = question["id"]
            if key in rows:
                continue
            row = compute(question)
            f.write(json.dumps(row, ensure_ascii=False) + "\n")
            f.flush()
            rows[key] = row
            if progress:
                progress()
    return {q["id"]: rows[q["id"]] for q in questions}

def summarise(groups, faithfulness=False):
    import numpy as np

    report = {"datasets": {}, "comparisons": [], "examples": {"wins": [], "losses": []}}
    verifier = None
    for dataset, conditions in groups.items():
        metrics = report["datasets"][dataset] = {}
        for condition, (questions, rows, answers) in conditions.items():
            n = len(questions)
            declined = sum(r["declined"] for r in rows.values())
            searches = sum(r["pubmed_used"] for r in rows.values())
            hits = sum(r["gold_hit"] for r in rows.values())
            latency = [r["latency_ms"] for r in rows.values()]
            m = metrics[condition] = dict(n=n, reader_n=sum(q["id"] in answers for q in questions),
                decline_rate=declined/n, answered_anyway=(n-declined)/n,
                median_ms=float(np.median(latency)), p90_ms=float(np.quantile(latency, .90)),
                pubmed_rate=searches/n, pubmed_searches=searches, gold_hits=hits,
                gold_hit_per_search=hits/searches if searches and dataset=="pubmedqa" else None,
                gold_hit_per_question=hits/n if dataset=="pubmedqa" and condition=="pubmed" else None,
                accuracy=None, ci=None, macro_f1=None, accuracy_answered=None, faithfulness=None)
            if dataset not in LABELS or m["reader_n"] != n:
                continue
            gold = [q["gold"] for q in questions]
            pred = [answers[q["id"]]["label"] for q in questions]
            accepted = [q for q in questions if not rows[q["id"]]["declined"]]
            m.update(accuracy=accuracy(gold, pred), ci=bootstrap_ci(gold, pred),
                     accuracy_answered=accuracy([q["gold"] for q in accepted],
                                                [answers[q["id"]]["label"] for q in accepted]))
            if dataset == "pubmedqa":
                m["macro_f1"] = macro_f1(gold, pred, LABELS[dataset])
                if faithfulness:
                    from .verify import NLIModel, verify_claims
                    verifier = verifier or NLIModel()
                    sample = subset(accepted, 50)
                    supported = 0
                    for q in sample:
                        key = q["id"]
                        sources = [{"n": n, "passages": [p]} for n, p in enumerate(reader_passages(rows[key]), 1)]
                        answer = answers[key]
                        verdict, = verify_claims([dict(text=answer["rationale"], citations=answer["citations"])],
                                                 sources, verifier)
                        supported += verdict["status"] == "supported"
                    m["faithfulness"] = {"n": len(sample), "supported": supported,
                                         "rate": supported / len(sample) if sample else None}

        for condition in ("library", "pubmed"):
            if "plain" not in metrics or condition not in metrics or metrics["plain"]["accuracy"] is None or metrics[condition]["accuracy"] is None:
                continue
            qs, rs, answers = conditions[condition]
            _, baseline_rows, baseline_answers = conditions["plain"]
            wins = losses = 0
            for q in qs:
                key = q["id"]
                plain = baseline_answers[key]["label"]
                corrective = answers[key]["label"]
                if (plain == q["gold"]) == (corrective == q["gold"]):
                    continue
                win = corrective == q["gold"]
                wins += win
                losses += not win
                bucket = report["examples"]["wins" if win else "losses"]
                if len(bucket) < 5 and not any(e["id"] == key and e["dataset"] == dataset for e in bucket):
                    def evidence(row):
                        return [{"title": p["title"], "score": p["score"]} for p in row["passages"][:2]]
                    bucket.append(dict(dataset=dataset, id=key, question=q["question"], gold=q["gold"],
                                       condition=condition, plain=plain, corrective=corrective,
                                       decision=rs[key]["decision"], declined=rs[key]["declined"],
                                       baseline_evidence=evidence(baseline_rows[key]), evidence=evidence(rs[key])))
            report["comparisons"].append(dict(dataset=dataset, condition=condition, n=len(qs),
                wins=wins, losses=losses, difference=(wins-losses)/len(qs), p=mcnemar(wins, losses)))
    return report


def render_report(report):
    def pct(x):
        return "pending" if x is None else f"{100*x:.1f}%"

    lines = ["# Phase 6 retrieval evaluation", "",
             "Fixed seed 42. Latencies are retrieval milliseconds. Answer metrics require complete reader caches.",
             "In-scope decline is the false-decline rate. Answered accuracy excludes retrieval declines; "
             "overall accuracy includes the forced reader answers on those questions.", ""]
    for dataset, conditions in report["datasets"].items():
        lines.extend([f"## {dataset}", ""])
        if dataset == "out_of_scope":
            lines += ["| Condition | n | Declined | Answered anyway | Median ms | p90 ms | PubMed |",
                      "|---|---:|---:|---:|---:|---:|---:|"]
            for c, m in conditions.items():
                lines.append(f"| {c} | {m['n']} | {pct(m['decline_rate'])} | {pct(m['answered_anyway'])} | "
                             f"{m['median_ms']:.0f} | {m['p90_ms']:.0f} | {pct(m['pubmed_rate'])} |")
        else:
            lines += ["| Condition | n | Accuracy | 95% CI | Macro-F1 | False decline | Answered accuracy | "
                      "Median ms | p90 ms | PubMed |", "|---|---:|---:|---|---:|---:|---:|---:|---:|---:|"]
            for c, m in conditions.items():
                interval = " to ".join(map(pct, m["ci"])) if m["ci"] else "pending"
                f1 = pct(m["macro_f1"]) if dataset == "pubmedqa" else "n/a"
                lines.append(f"| {c} | {m['n']} | {pct(m['accuracy'])} | {interval} | {f1} | "
                             f"{pct(m['decline_rate'])} | {pct(m['accuracy_answered'])} | {m['median_ms']:.0f} | "
                             f"{m['p90_ms']:.0f} | {pct(m['pubmed_rate'])} |")
        lines.append("")
        if dataset == "pubmedqa" and "pubmed" in conditions:
            m = conditions["pubmed"]
            lines += [f"Gold PMID selected for fetching in {m['gold_hits']} of {m['pubmed_searches']} fallbacks "
                      f"({pct(m['gold_hit_per_search'])}) and {pct(m['gold_hit_per_question'])} of all questions. "
                      "These articles were excluded before grading.", ""]
        for c, m in conditions.items():
            f = m["faithfulness"]
            if f:
                lines += [f"{c} rationale support: {f['supported']}/{f['n']} ({pct(f['rate'])}).", ""]
    lines += ["## Paired comparisons", ""]
    if not report["comparisons"]:
        lines += ["Pending complete paired reader answers.", ""]
    for comparison in report["comparisons"]:
        d, p = comparison["difference"], comparison["p"]
        result = "tied" if d == 0 else ("beat plain" if d > 0 else "trailed plain")
        lines.append(f"- {comparison['dataset']} {comparison['condition']} {result} by {100*abs(d):.1f} percentage "
                     f"points ({comparison['wins']} wins, {comparison['losses']} losses; exact McNemar "
                     f"p = {p:.4g}, {'significant' if p < .05 else 'not significant'} at 0.05).")
    for direction, examples in report["examples"].items():
        lines += ["", f"### Corrective {direction}", ""]
        for e in examples:
            def titles(items):
                return ", ".join(f"{p['title']} ({p['score']})" for p in items) or "no passages"
            lines.append(f"- {e['question']} Gold {e['gold']}; plain {e['plain']} using "
                         f"{titles(e['baseline_evidence'])}; {e['condition']} {e['corrective']} using "
                         f"{titles(e['evidence'])} (decision {e['decision']}, declined {e['declined']}).")
        if not examples:
            lines.append("No examples available.")
    lines += ["", "## Limits", "", "The fallback reflects live PubMed. Dense and cross-encoder scores are on "
              "different scales. Reported examples describe retrieval differences, not causal proof. The first 12 "
              "decline probes also informed threshold calibration. Retrieval uses the first 500 normalized stem "
              "characters to respect the application limit; readers receive the full stem. The closed-book floor "
              "has no sources to support its rationale. Bootstrap intervals use 1,000 resamples with seed 42."]
    return "\n".join(lines) + "\n"
