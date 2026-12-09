"""Phase 6 benchmark CLI. Dry-run retrieval is the default."""
import argparse
import hashlib
import json
import logging
import math
import os
import sys
import time
from contextlib import ExitStack
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from rag import config, evaluation as ev
from rag.corrective import CorrectiveRetriever
from rag.retriever import Retriever
from rag.sources.pubmed import PubMedClient

DATASETS = ("pubmedqa", "medqa", "out_of_scope")
DEFAULT_MODEL = "claude-haiku-5-5"
RAW = ROOT / "data/raw/eval"
OUT = ROOT / "models/rag/statpearls/evaluation"


class BenchmarkPubMed(PubMedClient):
    """Count the target among PMIDs chosen for fetching; exclude it before grading/ranking."""
    target = None
    hit = False

    def fetch_articles(self, pmids):
        self.hit = self.target is not None and self.target in pmids
        return super().fetch_articles([p for p in pmids if p != self.target])


def arguments(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--dataset", choices=(*DATASETS, "all"), default="all")
    p.add_argument("--conditions", nargs="+", choices=ev.CONDITIONS, default=list(ev.CONDITIONS))
    p.add_argument("--output", type=Path, default=OUT)
    p.add_argument("--limit", type=int, default=300)
    p.add_argument("--k", type=int, default=5)
    mode = p.add_mutually_exclusive_group()
    for flag in ("--dry-run", "--run-reader", "--score-only"):
        mode.add_argument(flag, action="store_true")
    p.add_argument("--yes-spend", action="store_true")
    p.add_argument("--reader-model", default=DEFAULT_MODEL)
    p.add_argument("--faithfulness", action="store_true")
    args = p.parse_args(argv)
    if args.run_reader != args.yes_spend:
        p.error("Paid reading requires both --run-reader and --yes-spend")
    if args.faithfulness and not (args.run_reader or args.score_only):
        p.error("--faithfulness needs cached reader answers")
    if args.limit < 1 or not 1 <= args.k <= config.MAX_TOP_K:
        p.error("limit must be positive and k within the app range")
    return args


def paid_reader(model):
    from anthropic import Anthropic
    # The SDK retries transient connection, rate limit and server errors with exponential backoff.
    client = Anthropic(api_key=os.environ["ANTHROPIC_API_KEY"], max_retries=5)

    def answer(q, row, dataset):
        labels = ev.LABELS[dataset]
        message = client.messages.create(model=model, temperature=0, max_tokens=256,
            messages=[{"role": "user", "content": ev.build_prompt(q, row)}],
            output_config={"format": {"type": "json_schema", "schema": ev.answer_schema(labels)}})
        output = "".join(block.text for block in message.content if block.type == "text")
        parsed = ev.parse_answer(output, labels, len(ev.reader_passages(row)))
        return dict(id=q["id"], model=model, declined=row["declined"], **parsed)
    return answer


def check_settings(path, value):
    if path.exists():
        if json.loads(path.read_text(encoding="utf-8")) != value:
            raise ValueError(f"Cache settings differ: {path}. Choose a separate --output directory.")
    else:
        ev.write_json(path, value)


def run(args, out=OUT, reader_factory=paid_reader):
    out.mkdir(parents=True, exist_ok=True)
    pubmed = BenchmarkPubMed()
    retriever = Retriever("statpearls")
    corrective = CorrectiveRetriever(retriever, pubmed=pubmed)
    reader = None
    groups = {}
    budget = {"calls": 0, "estimated_input_tokens": 0, "estimated_output_tokens": 0}
    datasets = DATASETS if args.dataset == "all" else (args.dataset,)
    check_settings(out / "retrieval_settings.json", dict(k=args.k, version=1,
                   library=retriever._read_manifest(), relevant=config.RELEVANT_SCORE, keep=config.KEEP_SCORE))
    for dataset in datasets:
        questions = ev.subset(ev.load_dataset(dataset, RAW, ROOT / "training/eval_out_of_scope.json"), args.limit)
        check_settings(out / f"ids_{dataset}_{args.limit}.json", [q["id"] for q in questions])
        groups[dataset] = {}
        for condition in dict.fromkeys(args.conditions):
            path = out / f"retrieval_{dataset}_{condition}.jsonl"
            if args.run_reader or args.score_only:
                cache = ev.read_cache(path)
                if any(q["id"] not in cache for q in questions):
                    raise ValueError(f"Incomplete retrieval cache: {path}. Finish the dry run first.")
                rows = {q["id"]: cache[q["id"]] for q in questions}
            else:
                def compute(q):
                    pubmed.target, pubmed.hit = q.get("pmid"), False
                    row = ev.retrieve(q, condition, args.k, retriever, corrective)
                    row["gold_hit"] |= pubmed.hit
                    if row["pubmed"].get("error") == "PubMed could not be reached.":
                        raise RuntimeError("PubMed unavailable. Resume to retry this question.")
                    return row

                cached_ids = ev.read_cache(path).keys()
                missing = sum(q["id"] not in cached_ids for q in questions)
                start, done = time.monotonic(), 0

                def progress():
                    nonlocal done
                    done += 1
                    if done == 1 or done % 10 == 0 or done == missing:
                        eta = (time.monotonic()-start) / done * (missing-done)
                        print(f"{dataset}/{condition} {len(questions)-missing+done}/{len(questions)} ETA {eta/60:.1f} min", flush=True)
                rows = ev.resume(path, questions, compute, progress)

            answers = {}
            if dataset in ev.LABELS:
                answer_path = out / f"answers_{dataset}_{condition}.jsonl"
                answers = ev.read_cache(answer_path)
                if any(a["model"] != args.reader_model for a in answers.values()):
                    raise ValueError("Reader model differs from cached answers")
                for q in questions:
                    if q["id"] in answers:
                        continue
                    budget["calls"] += 1
                    chars = len(ev.build_prompt(q, rows[q["id"]])) + len(json.dumps(ev.answer_schema(ev.LABELS[dataset])))
                    budget["estimated_input_tokens"] += math.ceil(chars/4) + 16
                    budget["estimated_output_tokens"] += 100
                if args.run_reader:
                    if not args.yes_spend:
                        raise ValueError("Missing reader spend approval")
                    if reader is None:
                        reader = reader_factory(args.reader_model)
                    answers = ev.resume(answer_path, questions, lambda q: reader(q, rows[q["id"]], dataset))
            groups[dataset][condition] = (questions, rows, answers)
    from rag.evaluation import summarise, render_report
    results = summarise(groups, args.faithfulness)
    results["reader_budget_before_run"] = budget
    results["reader_model"] = args.reader_model
    ev.write_json(out / "results.json", results)
    (out / "REPORT.md").write_text(render_report(results), encoding="utf-8", newline="\n")
    print(json.dumps(budget), flush=True)
    return results


if __name__ == "__main__":
    # Upstream logs a network exception which can contain an NCBI request URL.
    logging.getLogger("medpilot.rag").setLevel(logging.ERROR)
    with ExitStack() as stack:
        args = arguments()
        args.output.mkdir(parents=True, exist_ok=True)
        # Advisory OS lock is released on exit, including a crash.
        from filelock import FileLock
        stack.enter_context(FileLock(str(args.output / ".phase6.lock"), timeout=0))
        run(args, args.output)
