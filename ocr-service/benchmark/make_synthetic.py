"""Generate labelled synthetic lab reports for the OCR benchmark (works on macOS, Linux, Windows).

    python benchmark/make_synthetic.py [--count 30] [--seed 11]

Writes images to benchmark/synthetic/ and a labels file benchmark/labels_synthetic.json in the same
format as labels.json, so:  python benchmark/run.py --labels benchmark/labels_synthetic.json

Values are random but fictional. Each report gets one degradation: clean, faded photocopy (noise + low
contrast), phone photo (tilt, shadow, blur) or low resolution. Ground truth is written as the images are drawn.
"""
import argparse
import json
import os
import random

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "synthetic")
FONT_CANDIDATES = [
    "/System/Library/Fonts/Supplemental/Arial.ttf",
    "/Library/Fonts/Arial.ttf",
    "C:/Windows/Fonts/arial.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
]
A4 = (1240, 1754)

# name, unit, (low, high), decimals
PANELS = {
    "CBC": [
        ("Hemoglobin", "g/dL", (13.0, 17.0), 1), ("Hematocrit (HCT)", "%", (40, 50), 1),
        ("RBC Count", "x10^6/uL", (4.5, 5.5), 2), ("MCV", "fL", (80, 100), 1), ("MCH", "pg", (27, 33), 1),
        ("MCHC", "g/dL", (32, 36), 1), ("WBC Count", "x10^3/uL", (4.0, 11.0), 1),
        ("Platelet Count", "x10^3/uL", (150, 450), 0),
    ],
    "LFT": [
        ("Total Bilirubin", "mg/dl", (0.1, 1.2), 1), ("ALT (SGPT)", "U/L", (7, 56), 0),
        ("AST (SGOT)", "U/L", (10, 40), 0), ("Alkaline Phosphatase", "U/L", (44, 147), 0),
        ("Albumin", "g/dl", (3.5, 5.0), 1),
    ],
    "RFT": [
        ("Urea", "mg/dl", (15, 45), 0), ("Creatinine", "mg/dl", (0.6, 1.1), 2),
        ("Uric Acid", "mg/dl", (2.6, 6.0), 1), ("Sodium", "mmol/l", (135, 145), 0),
        ("Potassium", "mmol/l", (3.5, 5.0), 1),
    ],
}


def font(size):
    for path in FONT_CANDIDATES:
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def fmt(number, decimals):
    return f"{number:.{decimals}f}"


def make_rows(rng, panel):
    rows = []
    for name, unit, (low, high), decimals in PANELS[panel]:
        span = high - low
        # about 1 in 3 values falls outside the reference range
        value = rng.uniform(low - 0.4 * span, high + 0.4 * span) if rng.random() < 0.33 else rng.uniform(low, high)
        value = max(value, 0.1 if decimals else 1)
        rows.append([name, fmt(value, decimals), unit, f"{fmt(low, decimals)} - {fmt(high, decimals)}"])
    return rows


def draw_report(panel, rows, rng):
    img = Image.new("RGB", A4, "white")
    draw = ImageDraw.Draw(img)
    big, text = font(34), font(28)
    draw.text((60, 60), "MedPilot Demo Diagnostic Laboratory", font=big, fill="black")
    draw.text((60, 110), "Sample report for software testing. Fictional patient.", font=text, fill="black")
    draw.line([(60, 160), (A4[0] - 60, 160)], fill="black", width=2)
    draw.text((60, 190), f"Patient: Test Patient {rng.randint(100, 999)}   Age/Sex: {rng.randint(18, 80)} / M", font=text, fill="black")
    draw.text((60, 260), f"{panel} REPORT", font=big, fill="black")
    y = 330
    for x, label in zip((60, 460, 700, 900), ("Test", "Result", "Unit", "Reference Range")):
        draw.text((x, y), label, font=text, fill="black")
    draw.line([(60, y + 40), (A4[0] - 60, y + 40)], fill="black", width=2)
    y += 60
    for name, value, unit, rng_text in rows:
        for x, cell in zip((60, 460, 700, 900), (name, value, unit, rng_text)):
            draw.text((x, y), cell, font=text, fill="black")
        y += 52
    return img


def degrade(img, kind, rng):
    arr = np.array(img)
    if kind == "faded":
        arr = (arr.astype(np.float32) * 0.45 + 120).clip(0, 255)
        arr = (arr + np.random.normal(0, 22, arr.shape)).clip(0, 255).astype(np.uint8)
        arr = cv2.GaussianBlur(arr, (3, 3), 0)
    elif kind == "phone":
        h, w = arr.shape[:2]
        matrix = cv2.getRotationMatrix2D((w / 2, h / 2), rng.uniform(-5, 5), 1.0)
        arr = cv2.warpAffine(arr, matrix, (w, h), borderValue=(200, 200, 200))
        shade = np.linspace(rng.uniform(0.6, 0.85), 1.0, w, dtype=np.float32)[None, :, None]
        arr = (arr * shade).clip(0, 255).astype(np.uint8)
        arr = cv2.GaussianBlur(arr, (5, 5), 0)
    elif kind == "lowres":
        h, w = arr.shape[:2]
        arr = cv2.resize(arr, (w // 3, h // 3), interpolation=cv2.INTER_AREA)
    return Image.fromarray(arr)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--count", type=int, default=30)
    parser.add_argument("--seed", type=int, default=11)
    args = parser.parse_args()
    rng = random.Random(args.seed)
    np.random.seed(args.seed)
    os.makedirs(OUT, exist_ok=True)

    kinds = ["clean", "faded", "phone", "lowres"]
    panels = list(PANELS)
    labels = {}
    for i in range(args.count):
        panel, kind = panels[i % len(panels)], kinds[i % len(kinds)]
        rows = make_rows(rng, panel)
        name = f"{i + 1:02d}_{panel.lower()}_{kind}.jpg"
        degrade(draw_report(panel, rows, rng), kind, rng).save(os.path.join(OUT, name), quality=88)
        labels[f"synthetic/{name}"] = rows
    path = os.path.join(HERE, "labels_synthetic.json")
    with open(path, "w") as handle:
        json.dump(labels, handle, indent=1)
    print(f"wrote {len(labels)} reports to {OUT} and {path}")


if __name__ == "__main__":
    main()
