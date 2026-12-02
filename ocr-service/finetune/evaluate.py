"""Evaluate base vs fine-tuned Qwen2.5-VL on the held-out splits.

  1) predictions (GPU):
       python finetune/evaluate.py predict --split test --tag base
       python finetune/evaluate.py predict --split test --tag qlora --adapter finetune/runs/qlora-r16/adapter
       (repeat with --split test_layout)
  2) report (CPU, no torch needed):
       python finetune/evaluate.py compare --base base --tuned qlora --out finetune/RESULTS.md

Metrics per model and split: field accuracy (name / value / unit / range), value character error rate,
schema-valid JSON rate, abstention rate and hallucination rate on deliberately destroyed cells, a breakdown
by degradation type, and a paired bootstrap 95% CI + p-value for the value-accuracy difference.
Decoding is greedy (temperature 0), as in production.
"""
import argparse
import collections
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from sft_utils import load_jsonl, paired_bootstrap, score_example  # noqa: E402

SPLITS = ("test", "test_layout")


def predict(args):
    import torch
    from PIL import Image
    from transformers import AutoProcessor, BitsAndBytesConfig, Qwen2_5_VLForConditionalGeneration

    from train_qlora import serving_view

    dtype = torch.bfloat16 if torch.cuda.is_bf16_supported() else torch.float16
    processor = AutoProcessor.from_pretrained(args.adapter or args.model, min_pixels=256 * 28 * 28,
                                              max_pixels=args.max_pixels)
    processor.tokenizer.padding_side = "left"
    model = Qwen2_5_VLForConditionalGeneration.from_pretrained(
        args.model, torch_dtype=dtype, device_map="auto",
        quantization_config=BitsAndBytesConfig(load_in_4bit=True, bnb_4bit_quant_type="nf4",
                                               bnb_4bit_use_double_quant=True, bnb_4bit_compute_dtype=dtype))
    if args.adapter:
        from peft import PeftModel

        model = PeftModel.from_pretrained(model, args.adapter)
    model.eval()

    examples = load_jsonl(os.path.join(args.data, f"{args.split}.jsonl"))
    out_path = os.path.join(args.data, f"pred_{args.tag}_{args.split}.jsonl")
    with open(out_path, "w") as handle:
        for ex in examples:
            prompt = processor.apply_chat_template(ex["messages"][:1], tokenize=False, add_generation_prompt=True)
            image = serving_view(Image.open(os.path.join(args.data, ex["image"])), args.max_side)
            inputs = processor(text=[prompt], images=[[image]], return_tensors="pt").to(model.device)
            started = time.perf_counter()
            with torch.no_grad():
                output = model.generate(**inputs, max_new_tokens=1024, do_sample=False)
            text = processor.batch_decode(output[:, inputs["input_ids"].shape[1]:], skip_special_tokens=True)[0]
            handle.write(json.dumps({"id": ex["id"], "text": text,
                                     "seconds": round(time.perf_counter() - started, 2)}) + "\n")
            handle.flush()
    print(f"wrote {out_path}")


def summarise(examples, preds):
    by_id = {p["id"]: p["text"] for p in preds}
    rows, per_degradation = [], collections.defaultdict(list)
    for ex in examples:
        scored = score_example(ex, by_id.get(ex["id"], ""))
        rows.append(scored)
        for kind in ex["meta"]["degradations"]:
            per_degradation[kind].append(scored)
    return rows, per_degradation


def totals(rows):
    keys = ("expected", "found", "name", "value", "unit", "range", "valueCharErrors", "valueChars",
            "schema_valid", "unreadable", "abstained", "hallucinated")
    t = {k: sum(r[k] for r in rows) for k in keys}
    t["reports"] = len(rows)
    return t


def pct(a, b):
    return f"{100 * a / b:.1f}%" if b else "n/a"


def compare(args):
    lines = [f"# Fine-tuning results: `{args.base}` vs `{args.tuned}`", ""]
    for split in SPLITS:
        path = os.path.join(args.data, f"{split}.jsonl")
        base_p = os.path.join(args.data, f"pred_{args.base}_{split}.jsonl")
        tuned_p = os.path.join(args.data, f"pred_{args.tuned}_{split}.jsonl")
        if not all(os.path.exists(p) for p in (path, base_p, tuned_p)):
            lines.append(f"## {split}\n\nskipped: predictions missing\n")
            continue
        examples = load_jsonl(path)
        base_rows, base_deg = summarise(examples, load_jsonl(base_p))
        tuned_rows, tuned_deg = summarise(examples, load_jsonl(tuned_p))
        title = "in-distribution layouts" if split == "test" else "held-out layout (never seen in training)"
        lines += [f"## {split}: {title}", "",
                  "| Model | Reports | Rows found | Name | Value | Unit | Range | Value CER | Valid JSON | "
                  "Abstained | Hallucinated |", "|---|---|---|---|---|---|---|---|---|---|---|"]
        for tag, rows in ((args.base, base_rows), (args.tuned, tuned_rows)):
            t = totals(rows)
            e = t["expected"]
            lines.append(f"| {tag} | {t['reports']} | {t['found']}/{e} | {pct(t['name'], e)} | {pct(t['value'], e)} | "
                         f"{pct(t['unit'], e)} | {pct(t['range'], e)} | {pct(t['valueCharErrors'], t['valueChars'])} | "
                         f"{pct(t['schema_valid'], t['reports'])} | {pct(t['abstained'], t['unreadable'])} | "
                         f"{pct(t['hallucinated'], t['unreadable'])} |")
        a = [r["value"] / r["expected"] for r in base_rows]
        b = [r["value"] / r["expected"] for r in tuned_rows]
        boot = paired_bootstrap(a, b, seed=1)
        lines += ["", f"Value accuracy change (per-report mean): {100 * boot['delta']:+.1f} points, 95% CI "
                      f"[{100 * boot['ci95'][0]:+.1f}, {100 * boot['ci95'][1]:+.1f}], one-sided p = {boot['p_value']:.3f} "
                      f"(paired bootstrap, 2000 resamples).", "",
                  "| Degradation | Reports | Value acc. base | Value acc. tuned |", "|---|---|---|---|"]
        for kind in sorted(base_deg):
            tb, tt = totals(base_deg[kind]), totals(tuned_deg[kind])
            lines.append(f"| {kind} | {tb['reports']} | {pct(tb['value'], tb['expected'])} | "
                         f"{pct(tt['value'], tt['expected'])} |")
        lines.append("")
    report = "\n".join(lines)
    with open(args.out, "w") as handle:
        handle.write(report)
    print(report)


def main():
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("predict")
    p.add_argument("--model", default="Qwen/Qwen2.5-VL-3B-Instruct")
    p.add_argument("--adapter")
    p.add_argument("--split", choices=SPLITS, default="test")
    p.add_argument("--tag", required=True)
    p.add_argument("--max-side", type=int, default=1280)
    p.add_argument("--max-pixels", type=int, default=1280 * 28 * 28)
    c = sub.add_parser("compare")
    c.add_argument("--base", default="base")
    c.add_argument("--tuned", default="qlora")
    c.add_argument("--out", default=os.path.join(HERE, "RESULTS.md"))
    for s in (p, c):
        s.add_argument("--data", default=os.path.join(HERE, "data"))
    args = parser.parse_args()
    predict(args) if args.cmd == "predict" else compare(args)


if __name__ == "__main__":
    main()
