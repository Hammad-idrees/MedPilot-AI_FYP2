"""Benchmark the OCR readers on labelled reports.

    python benchmark/run.py [--engines paddle,vision,vision+paddle] [--out benchmark/results.md]

Engines (run in-process; run one engine per invocation for a fair peak-RAM figure):
    paddle         PaddleOCR + rule parser only (VISION_ENABLED=false)
    vision         Qwen2.5-VL through Ollama only (no PaddleOCR fallback, no cross-check)
    vision+paddle  Qwen2.5-VL primary with the PaddleOCR cross-check

Needs `ollama serve` with the model pulled for the vision engines, and the paddle requirements installed
(run those in Docker, Linux or Colab: PaddleOCR hangs on Apple Silicon macOS). Engines that cannot start
are reported as skipped, never silently scored as zero.
"""
import argparse
import json
import os
import resource
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))

from metrics import add_scores, percent, score_report  # noqa: E402

ENGINES = {
    "paddle": {"VISION_ENABLED": "false", "PADDLEOCR_ENABLED": "true", "OCR_CROSSCHECK_ENABLED": "false"},
    "vision": {"VISION_ENABLED": "true", "PADDLEOCR_ENABLED": "false", "OCR_CROSSCHECK_ENABLED": "false"},
    "vision+paddle": {"VISION_ENABLED": "true", "PADDLEOCR_ENABLED": "true", "OCR_CROSSCHECK_ENABLED": "true"},
}


def peak_ram_mb():
    peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    return round(peak / (1024 * 1024) if sys.platform == "darwin" else peak / 1024)


def run_engine(name, labels):
    from fastapi.testclient import TestClient

    os.environ.update(ENGINES[name])
    import app as service

    results, seconds = [], []
    with TestClient(service.app) as client:
        for rel, expected in labels.items():
            path = os.path.normpath(os.path.join(HERE, rel))
            with open(path, "rb") as handle:
                started = time.perf_counter()
                response = client.post("/extract", files={"file": (os.path.basename(path), handle)})
                elapsed = time.perf_counter() - started
            if response.status_code != 200:
                return {"skipped": f"{os.path.basename(path)}: HTTP {response.status_code} {response.text[:120]}"}
            body = response.json()
            score = score_report(expected, body["rows"])
            score.update(file=os.path.basename(path), seconds=round(elapsed, 1), engine=body.get("engine"),
                         fallback=body.get("fallbackReason"))
            results.append(score)
            seconds.append(elapsed)
    return {"reports": results, "total": add_scores(results), "secondsPerPage": round(sum(seconds) / len(seconds), 1),
            "peakRamMb": peak_ram_mb()}


def table(results):
    lines = ["| Engine | Rows found | Name | Value | Unit | Range | Value CER | s/page | Peak RAM MB |",
             "|---|---|---|---|---|---|---|---|---|"]
    for name, res in results.items():
        if "skipped" in res:
            lines.append(f"| {name} | skipped: {res['skipped']} | | | | | | | |")
            continue
        t = res["total"]
        lines.append(
            f"| {name} | {t['found']}/{t['expected']} | {percent(t['name'], t['expected'])}% | "
            f"{percent(t['value'], t['expected'])}% | {percent(t['unit'], t['expected'])}% | "
            f"{percent(t['range'], t['expected'])}% | {percent(t['valueCharErrors'], t['valueChars'])}% | "
            f"{res['secondsPerPage']} | {res['peakRamMb']} |")
    return "\n".join(lines)


def per_report(results):
    out = []
    for name, res in results.items():
        if "skipped" in res:
            continue
        out.append(f"\n### {name}\n\n| Report | Found | Value ok | Extra rows | Seconds | Fallback |\n|---|---|---|---|---|---|")
        for r in res["reports"]:
            out.append(f"| {r['file']} | {r['found']}/{r['expected']} | {r['value']}/{r['expected']} | {r['extra']} | "
                       f"{r['seconds']} | {r['fallback'] or '-'} |")
    return "\n".join(out)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--engines", default="paddle,vision,vision+paddle")
    parser.add_argument("--labels", default=os.path.join(HERE, "labels.json"))
    parser.add_argument("--out", default=os.path.join(HERE, "results.md"))
    args = parser.parse_args()
    with open(args.labels) as handle:
        labels = json.load(handle)

    results = {}
    for name in [e.strip() for e in args.engines.split(",") if e.strip()]:
        if name not in ENGINES:
            parser.error(f"unknown engine {name}")
        print(f"running {name} ...", flush=True)
        try:
            results[name] = run_engine(name, labels)
        except Exception as exc:  # engine not installed or crashed: say so
            results[name] = {"skipped": f"{type(exc).__name__}: {str(exc)[:120]}"}
    report = f"# OCR benchmark\n\nReports: {len(labels)} labelled.\n\n{table(results)}\n{per_report(results)}\n"
    with open(args.out, "w") as handle:
        handle.write(report)
    print(report)


if __name__ == "__main__":
    main()
