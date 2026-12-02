"""Build the supervised fine-tuning dataset for the Qwen2.5-VL lab-report reader.

    python finetune/make_dataset.py [--train 600] [--val 80] [--test 80] [--test-layout 80] [--seed 7]

Why a new generator (the benchmark one is too easy to learn from):
  * 4 page layouts. Layout "grouped" never appears in train/val; it is only used for the `test_layout` split,
    so the evaluation measures generalisation to an unseen layout rather than memorisation of one template.
  * 8 panels, name synonyms/abbreviations, qualitative results (Positive / Reactive), comparison values
    (<0.5, >1000), and distractor columns (H / L flag, method) that the model must NOT copy into `value`.
  * Abstention examples: an ink smudge is drawn over some result cells and the target value is "", which teaches
    the behaviour the production prompt asks for ("return an empty value rather than guessing").
  * A stochastic degradation pipeline (perspective, rotation, shadow, blur, noise, fading, JPEG, downscale,
    stamp, fold crease) with a sampled severity, so the training distribution covers real scan failures.

Outputs (finetune/data/, git-ignored):
  images/*.jpg
  train.jsonl, val.jsonl, test.jsonl, test_layout.jsonl   chat format used by train_qlora.py / evaluate.py
  labels_test.json, labels_test_layout.json               benchmark format, for benchmark/run.py on Ollama

Each JSONL line: {"id", "image", "messages", "meta"}; the assistant message is exactly the JSON the production
schema (vision_reader.VisionResponse) accepts, so training, evaluation and serving share one contract.
"""
import argparse
import json
import math
import os
import random
import sys

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))

from vision_reader import VISION_PROMPT, VisionResponse  # noqa: E402

A4 = (1240, 1754)
TRAIN_LAYOUTS = ("classic", "flagged", "grid")
HELDOUT_LAYOUT = "grouped"

# display names (first is canonical, others are synonyms seen on real reports), unit, (low, high), decimals
PANELS = {
    "Complete Blood Count": [
        (["Hemoglobin", "Haemoglobin", "Hb"], "g/dL", (13.0, 17.0), 1),
        (["Hematocrit (HCT)", "PCV", "Haematocrit"], "%", (40, 50), 1),
        (["RBC Count", "Red Blood Cells", "Total RBC"], "x10^6/uL", (4.5, 5.5), 2),
        (["MCV"], "fL", (80, 100), 1), (["MCH"], "pg", (27, 33), 1), (["MCHC"], "g/dL", (32, 36), 1),
        (["WBC Count", "Total Leucocyte Count", "TLC"], "x10^3/uL", (4.0, 11.0), 1),
        (["Platelet Count", "Platelets"], "x10^3/uL", (150, 450), 0),
    ],
    "Liver Function Tests": [
        (["Total Bilirubin", "Bilirubin Total"], "mg/dL", (0.1, 1.2), 1),
        (["ALT (SGPT)", "SGPT", "Alanine Aminotransferase"], "U/L", (7, 56), 0),
        (["AST (SGOT)", "SGOT"], "U/L", (10, 40), 0),
        (["Alkaline Phosphatase", "ALP"], "U/L", (44, 147), 0),
        (["Albumin", "Serum Albumin"], "g/dL", (3.5, 5.0), 1),
    ],
    "Renal Function Tests": [
        (["Urea", "Blood Urea"], "mg/dL", (15, 45), 0), (["Creatinine", "Serum Creatinine"], "mg/dL", (0.6, 1.1), 2),
        (["Uric Acid"], "mg/dL", (2.6, 6.0), 1), (["Sodium", "Na+"], "mmol/L", (135, 145), 0),
        (["Potassium", "K+"], "mmol/L", (3.5, 5.0), 1), (["Chloride", "Cl-"], "mmol/L", (98, 107), 0),
    ],
    "Lipid Profile": [
        (["Total Cholesterol", "Cholesterol"], "mg/dL", (0, 200), 0), (["Triglycerides", "TG"], "mg/dL", (0, 150), 0),
        (["HDL Cholesterol", "HDL-C"], "mg/dL", (40, 60), 0), (["LDL Cholesterol", "LDL-C"], "mg/dL", (0, 100), 0),
    ],
    "Thyroid Profile": [
        (["TSH"], "uIU/mL", (0.4, 4.0), 2), (["Free T4", "FT4"], "ng/dL", (0.8, 1.8), 2),
        (["Free T3", "FT3"], "pg/mL", (2.3, 4.2), 1),
    ],
    "Diabetes Panel": [
        (["Fasting Blood Glucose", "FBS", "Glucose (Fasting)"], "mg/dL", (70, 100), 0),
        (["HbA1c", "Glycated Hemoglobin"], "%", (4.0, 5.6), 1),
        (["Random Blood Sugar", "RBS"], "mg/dL", (70, 140), 0),
    ],
    "Inflammatory Markers": [
        (["C-Reactive Protein", "CRP"], "mg/L", (0, 5), 1), (["ESR"], "mm/hr", (0, 20), 0),
        (["Procalcitonin"], "ng/mL", (0, 0.5), 2),
    ],
    "Serology": [
        (["Dengue NS1 Antigen"], "", None, None), (["HBsAg"], "", None, None),
        (["Anti-HCV"], "", None, None), (["Typhidot IgM"], "", None, None),
    ],
}
QUALITATIVE = (("Positive", "Negative"), ("Reactive", "Non-Reactive"), ("Detected", "Not Detected"))
LABS = ["Crescent Diagnostic Centre", "Northgate Clinical Laboratory", "Riverside Pathology Lab",
        "Unity Medical Laboratory", "Al-Noor Diagnostics", "City Reference Lab"]
DOCTORS = ["Dr. A. Rahman", "Dr. S. Iqbal", "Dr. M. Khan", "Dr. R. Fatima", "Dr. T. Ahmed", "Dr. H. Siddiqui"]
FONT_FILES = {
    "sans": ["Arial.ttf", "DejaVuSans.ttf", "LiberationSans-Regular.ttf"],
    "serif": ["Times New Roman.ttf", "DejaVuSerif.ttf", "LiberationSerif-Regular.ttf"],
    "mono": ["Courier New.ttf", "DejaVuSansMono.ttf", "LiberationMono-Regular.ttf"],
    "hand": ["Bradley Hand Bold.ttf", "Chalkboard.ttc", "DejaVuSans-Oblique.ttf"],
}
FONT_DIRS = ["/System/Library/Fonts/Supplemental", "/Library/Fonts", "/System/Library/Fonts",
             "/usr/share/fonts/truetype/dejavu", "/usr/share/fonts/truetype/liberation", "C:/Windows/Fonts"]
_font_cache = {}


def font(style, size):
    key = (style, size)
    if key not in _font_cache:
        loaded = None
        for name in FONT_FILES[style] + FONT_FILES["sans"]:
            for folder in FONT_DIRS:
                path = os.path.join(folder, name)
                if os.path.exists(path):
                    loaded = ImageFont.truetype(path, size)
                    break
            if loaded:
                break
        _font_cache[key] = loaded or ImageFont.load_default()
    return _font_cache[key]


def fmt(number, decimals):
    return f"{number:.{decimals}f}"


# ---------------------------------------------------------------- content

def sample_rows(rng, panel):
    """Return rows as dicts with printed text and an optional H/L flag (the flag is a distractor)."""
    rows = []
    for names, unit, ref, decimals in PANELS[panel]:
        name = rng.choice(names) if rng.random() < 0.35 else names[0]
        if ref is None:  # qualitative test
            pos, neg = rng.choice(QUALITATIVE)
            rows.append({"testName": name, "value": pos if rng.random() < 0.3 else neg, "unit": "",
                         "referenceRange": neg, "flag": ""})
            continue
        low, high = ref
        span = high - low
        value = rng.uniform(low - 0.5 * span, high + 0.6 * span) if rng.random() < 0.35 else rng.uniform(low, high)
        value = max(value, 10 ** -decimals if decimals else 1)
        text = fmt(value, decimals)
        if rng.random() < 0.05:  # assay limit
            text = f"<{fmt(max(low, 10 ** -decimals if decimals else 1), decimals)}" if value < low else f">{fmt(high * 3, decimals)}"
        ref_text = f"< {fmt(high, decimals)}" if low == 0 else f"{fmt(low, decimals)} - {fmt(high, decimals)}"
        flag = "H" if value > high else "L" if value < low else ""
        rows.append({"testName": name, "value": text, "unit": unit, "referenceRange": ref_text, "flag": flag})
    return rows


def sample_metadata(rng, panel):
    return {"reportType": panel, "labName": rng.choice(LABS),
            "labDate": f"{rng.randint(1, 28):02d}/{rng.randint(1, 12):02d}/{rng.randint(2023, 2026)}",
            "referringPhysician": rng.choice(DOCTORS)}


# ---------------------------------------------------------------- rendering

def _header(draw, meta, rng, fonts):
    big, text = fonts
    draw.text((60, 50), meta["labName"], font=big, fill="black")
    draw.text((60, 100), "Fictional report generated for model training.", font=text, fill=(60, 60, 60))
    draw.line([(60, 145), (A4[0] - 60, 145)], fill="black", width=2)
    draw.text((60, 165), f"Patient: Training Case {rng.randint(1000, 9999)}    Age/Sex: {rng.randint(1, 90)} / "
              f"{rng.choice('MF')}", font=text, fill="black")
    draw.text((60, 205), f"Date: {meta['labDate']}    Referred by: {meta['referringPhysician']}", font=text, fill="black")
    draw.text((60, 260), meta["reportType"].upper(), font=big, fill="black")


def render(layout, meta, rows, rng):
    """Draw the report; return (image, value_boxes) where value_boxes[i] is the bbox of row i's value cell."""
    img = Image.new("RGB", A4, "white")
    draw = ImageDraw.Draw(img)
    style = rng.choice(["sans", "serif", "mono"])
    size = rng.randint(24, 30)
    big, text = font(style, size + 8), font(style, size)
    value_font = font("hand", size + 2) if rng.random() < 0.15 else text  # hand-filled results
    _header(draw, meta, rng, (big, text))
    row_h = size + rng.randint(18, 28)
    y = 330
    boxes = []

    if layout == "flagged":
        cols = [("Investigation", 60), ("Result", 470), ("Flag", 640), ("Unit", 730), ("Biological Ref. Interval", 920)]
    else:
        cols = [("Test", 60), ("Result", 460), ("Unit", 690), ("Reference Range", 900)]

    def header_row(y):
        for label, x in cols:
            draw.text((x, y), label, font=text, fill="black")
        draw.line([(60, y + row_h - 8), (A4[0] - 60, y + row_h - 8)], fill="black", width=2)
        return y + row_h + 4

    def cells(row):
        if layout == "flagged":
            return [row["testName"], row["value"], row["flag"], row["unit"], row["referenceRange"]]
        return [row["testName"], row["value"], row["unit"], row["referenceRange"]]

    if layout == "grouped":  # unseen at training time: two sub-sections with sub-headings and dotted leaders
        half = max(1, len(rows) // 2)
        groups = [("Section A", rows[:half]), ("Section B", rows[half:])]
        for title, group in groups:
            if not group:
                continue
            draw.text((60, y), title, font=big, fill=(30, 30, 30))
            y += row_h + 6
            for row in group:
                name = row["testName"]
                draw.text((80, y), name, font=text, fill="black")
                end = 80 + draw.textlength(name, font=text) + 10
                draw.text((end, y), "." * max(0, int((440 - end) / 8)), font=text, fill=(120, 120, 120))
                boxes.append(_draw_cell(draw, (460, y), row["value"], value_font))
                draw.text((690, y), row["unit"], font=text, fill="black")
                draw.text((900, y), row["referenceRange"], font=text, fill="black")
                y += row_h
            y += row_h // 2
        return img, boxes

    y = header_row(y)
    for i, row in enumerate(rows):
        if layout == "grid" and i % 2 == 0:
            draw.rectangle([(55, y - 6), (A4[0] - 55, y + row_h - 10)], fill=(238, 238, 238))
        for (label, x), cell in zip(cols, cells(row)):
            if label == "Result":
                bold = row["flag"] and layout != "classic"
                boxes.append(_draw_cell(draw, (x, y), cell, font(style, size + 2) if bold else value_font))
            else:
                draw.text((x, y), cell, font=text, fill="black")
        if layout == "grid":
            draw.line([(55, y + row_h - 10), (A4[0] - 55, y + row_h - 10)], fill=(150, 150, 150), width=1)
        y += row_h
    if layout == "grid":
        for _label, x in cols[1:]:
            draw.line([(x - 15, 325), (x - 15, y - 10)], fill=(150, 150, 150), width=1)
    draw.text((60, y + 40), "*** End of report ***  Verified electronically.", font=text, fill=(80, 80, 80))
    return img, boxes


def _draw_cell(draw, xy, text, cell_font):
    draw.text(xy, text, font=cell_font, fill="black")
    left, top, right, bottom = draw.textbbox(xy, text or " ", font=cell_font)
    return (left, top, right, bottom)


def smudge(img, box, rng):
    """Cover a value cell with an ink blot so it is genuinely unreadable (abstention target)."""
    arr = np.array(img)
    left, top, right, bottom = box
    cx, cy = (left + right) // 2, (top + bottom) // 2
    axes = (max(30, (right - left) // 2 + rng.randint(15, 35)), max(18, (bottom - top) // 2 + rng.randint(8, 18)))
    mask = np.zeros(arr.shape[:2], np.uint8)
    cv2.ellipse(mask, (cx, cy), axes, rng.uniform(-15, 15), 0, 360, 255, -1)
    mask = cv2.GaussianBlur(mask, (9, 9), 0).astype(np.float32) / 255
    ink = np.array([rng.randint(10, 60), rng.randint(10, 50), rng.randint(40, 110)], np.float32)
    arr = (arr * (1 - mask[..., None]) + ink * mask[..., None]).astype(np.uint8)
    return Image.fromarray(arr)


# ---------------------------------------------------------------- degradation

def degrade(img, rng, severity):
    """Apply a random subset of scan/photo artefacts; severity in [0, 1] scales every operation."""
    arr = np.array(img).astype(np.float32)
    h, w = arr.shape[:2]
    applied = []

    def maybe(p):
        return rng.random() < p * (0.4 + severity)

    if maybe(0.35):  # stamp
        cx, cy, r = rng.randint(700, 1100), rng.randint(200, 1500), rng.randint(70, 110)
        overlay = arr.copy()
        cv2.circle(overlay, (cx, cy), r, (190, 40, 40), 5)
        cv2.putText(overlay, "VERIFIED", (cx - r + 18, cy + 10), cv2.FONT_HERSHEY_SIMPLEX, 1.0, (190, 40, 40), 3)
        arr = cv2.addWeighted(overlay, 0.6, arr, 0.4, 0)
        applied.append("stamp")
    if maybe(0.3):  # fold crease
        x = rng.randint(w // 4, 3 * w // 4)
        band = np.exp(-((np.arange(w) - x) ** 2) / (2 * 6.0 ** 2)).astype(np.float32)
        arr = arr * (1 - 0.25 * band[None, :, None])
        applied.append("crease")
    if maybe(0.45):  # faded photocopy
        arr = arr * rng.uniform(0.45, 0.8) + rng.uniform(40, 120)
        applied.append("faded")
    if maybe(0.5):  # uneven lighting / shadow
        gx = np.linspace(rng.uniform(0.55, 0.9), 1.0, w, dtype=np.float32)
        gy = np.linspace(1.0, rng.uniform(0.7, 1.0), h, dtype=np.float32)
        arr = arr * (gy[:, None] * gx[None, :])[..., None]
        applied.append("shadow")
    arr = arr.clip(0, 255).astype(np.uint8)
    if maybe(0.5):  # phone photo geometry: perspective + rotation
        d = 0.02 * (0.5 + severity)  # small enough that no printed text leaves the frame
        src = np.float32([[0, 0], [w, 0], [w, h], [0, h]])
        dst = src + np.float32([[rng.uniform(-d, d) * w, rng.uniform(-d, d) * h] for _ in range(4)])
        arr = cv2.warpPerspective(arr, cv2.getPerspectiveTransform(src, dst), (w, h), borderValue=(190, 190, 190))
        matrix = cv2.getRotationMatrix2D((w / 2, h / 2), rng.uniform(-4, 4) * (0.5 + severity), 0.92)
        arr = cv2.warpAffine(arr, matrix, (w, h), borderValue=(190, 190, 190))
        applied.append("perspective")
    if maybe(0.45):  # defocus or motion blur
        if rng.random() < 0.5:
            k = 2 * rng.randint(1, 2 + int(2 * severity)) + 1
            arr = cv2.GaussianBlur(arr, (k, k), 0)
        else:
            k = rng.randint(5, 7 + int(6 * severity))
            kernel = np.zeros((k, k), np.float32)
            kernel[k // 2, :] = 1.0 / k
            angle = rng.uniform(0, 180)
            kernel = cv2.warpAffine(kernel, cv2.getRotationMatrix2D((k / 2, k / 2), angle, 1.0), (k, k))
            arr = cv2.filter2D(arr, -1, kernel / max(kernel.sum(), 1e-6))
        applied.append("blur")
    if maybe(0.4):  # sensor noise
        noise = np.random.default_rng(rng.randint(0, 2**31)).normal(0, 8 + 18 * severity, arr.shape)
        arr = (arr.astype(np.float32) + noise).clip(0, 255).astype(np.uint8)
        applied.append("noise")
    if maybe(0.35):  # low resolution
        f = rng.uniform(0.3, 0.6)
        arr = cv2.resize(arr, (int(w * f), int(h * f)), interpolation=cv2.INTER_AREA)
        applied.append("lowres")
    quality = rng.randint(30, 70) if maybe(0.4) else 88
    if quality < 88:
        applied.append("jpeg")
    return Image.fromarray(arr), quality, applied or ["clean"]


# ---------------------------------------------------------------- assembly

def target_json(meta, rows):
    body = {"rows": [{k: r[k] for k in ("testName", "value", "unit", "referenceRange")} for r in rows],
            "metadata": meta}
    VisionResponse.model_validate(body)  # the target must satisfy the production schema
    return json.dumps(body, ensure_ascii=False, separators=(",", ":"))


def make_example(idx, split, layout, rng, out_dir):
    panel = rng.choice(list(PANELS))
    meta = sample_metadata(rng, panel)
    rows = sample_rows(rng, panel)
    img, boxes = render(layout, meta, rows, rng)
    unreadable = []
    if rng.random() < 0.2:  # abstention example: 1-2 value cells destroyed, target value ""
        for i in rng.sample(range(len(rows)), k=min(len(rows), rng.choice([1, 1, 2]))):
            img = smudge(img, boxes[i], rng)
            rows[i]["value"] = ""
            unreadable.append(i)
    severity = rng.random()
    img, quality, applied = degrade(img, rng, severity)
    name = f"{split}_{idx:04d}_{layout}.jpg"
    img.save(os.path.join(out_dir, "images", name), quality=quality)
    return {
        "id": f"{split}_{idx:04d}",
        "image": f"images/{name}",
        "messages": [
            {"role": "user", "content": [{"type": "image"}, {"type": "text", "text": VISION_PROMPT}]},
            {"role": "assistant", "content": [{"type": "text", "text": target_json(meta, rows)}]},
        ],
        "meta": {"layout": layout, "panel": panel, "severity": round(severity, 3), "degradations": applied,
                 "unreadable": unreadable, "rows": len(rows)},
    }


def build(out_dir, counts, seed):
    os.makedirs(os.path.join(out_dir, "images"), exist_ok=True)
    np.random.seed(seed)
    summary = {}
    for offset, (split, count) in enumerate(counts.items()):
        rng = random.Random(seed * 1000 + offset)  # independent stream per split
        layouts = [HELDOUT_LAYOUT] if split == "test_layout" else list(TRAIN_LAYOUTS)
        examples = [make_example(i, split, layouts[i % len(layouts)], rng, out_dir) for i in range(count)]
        with open(os.path.join(out_dir, f"{split}.jsonl"), "w") as handle:
            for ex in examples:
                handle.write(json.dumps(ex, ensure_ascii=False) + "\n")
        if split.startswith("test"):
            labels = {}
            for ex in examples:
                rows = json.loads(ex["messages"][1]["content"][0]["text"])["rows"]
                labels[os.path.join("..", "finetune", os.path.basename(out_dir), ex["image"])] = [
                    [r["testName"], r["value"], r["unit"], r["referenceRange"]] for r in rows]
            with open(os.path.join(out_dir, f"labels_{split}.json"), "w") as handle:
                json.dump(labels, handle, indent=1)
        summary[split] = {"examples": count, "rows": sum(e["meta"]["rows"] for e in examples),
                          "abstention_cells": sum(len(e["meta"]["unreadable"]) for e in examples)}
    with open(os.path.join(out_dir, "summary.json"), "w") as handle:
        json.dump(summary, handle, indent=1)
    return summary


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", default=os.path.join(HERE, "data"))
    parser.add_argument("--train", type=int, default=600)
    parser.add_argument("--val", type=int, default=80)
    parser.add_argument("--test", type=int, default=80)
    parser.add_argument("--test-layout", type=int, default=80)
    parser.add_argument("--seed", type=int, default=7)
    args = parser.parse_args()
    counts = {"train": args.train, "val": args.val, "test": args.test, "test_layout": args.test_layout}
    print(json.dumps(build(args.out, counts, args.seed), indent=1))


if __name__ == "__main__":
    main()
