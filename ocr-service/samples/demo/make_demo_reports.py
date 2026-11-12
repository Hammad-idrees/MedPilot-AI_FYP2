"""Three FICTIONAL lab reports for demonstrating MedPilot's three OCR options.

    1_clean_digital_cbc.png        OCR only            crisp, printed: plain OCR reads it perfectly, no cost
    2_faded_photocopy_lft_rft.jpg  AI text clean-up    noisy, low contrast, typewriter font, a split row:
                                                       OCR makes character errors the AI text clean-up corrects
    3_phone_photo_handwritten.jpg  AI second reader    tilted phone photo, shadow, handwritten values and a
                                                       "Positive" result: the AI reads the picture itself

The patient, CNIC, phone and laboratory are invented. Run with the OCR service's Python:
    .venv\\Scripts\\python.exe samples\\demo\\make_demo_reports.py
"""
import os
import random

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

OUT = os.path.dirname(os.path.abspath(__file__))
FONTS = "C:/Windows/Fonts"
random.seed(7)
np.random.seed(7)


def font(name, size):
    return ImageFont.truetype(os.path.join(FONTS, name), size)


A4 = (1240, 1754)  # A4 at 150 dpi
LAB = "MedPilot Demo Diagnostic Laboratory"
FOOTER = "Sample report for software testing. Fictional patient and laboratory."


def header(draw, f_title, f_text, patient, report_title, y=60):
    draw.text((60, y), LAB, font=f_title, fill="black")
    draw.text((60, y + 50), "12 Demo Road, Lahore  |  Tel 042-0000000", font=f_text, fill="black")
    draw.line([(60, y + 95), (A4[0] - 60, y + 95)], fill="black", width=2)
    rows = [
        (f"Patient Name: {patient['name']}", f"MR No: {patient['mr']}"),
        (f"Age / Sex: {patient['age']}", f"CNIC: {patient['cnic']}"),
        (f"Referred By: {patient['doctor']}", f"Phone: {patient['phone']}"),
        (f"Report Date: {patient['date']}", "Sample: Blood"),
    ]
    yy = y + 115
    for left, right in rows:
        draw.text((60, yy), left, font=f_text, fill="black")
        draw.text((700, yy), right, font=f_text, fill="black")
        yy += 38
    draw.line([(60, yy + 10), (A4[0] - 60, yy + 10)], fill="black", width=2)
    draw.text((60, yy + 30), report_title, font=f_title, fill="black")
    return yy + 95


def handwrite(img, text, x, y, size=44, ink=(40, 70, 170)):
    """Hand-written look: every character its own size, tilt and baseline, in light uneven ink."""
    for ch in text:
        f = font("Inkfree.ttf", size + random.randint(-6, 8))
        bbox = f.getbbox(ch)
        cw, chh = max(1, bbox[2] - bbox[0] + 8), max(1, bbox[3] + 10)
        glyph = Image.new("L", (cw, chh), 0)
        ImageDraw.Draw(glyph).text((4 - bbox[0], 2), ch, font=f, fill=random.randint(150, 235))
        glyph = glyph.rotate(random.uniform(-14, 14), expand=True, resample=Image.BICUBIC)
        layer = Image.new("RGB", glyph.size, ink)
        img.paste(layer, (int(x), int(y + random.randint(-7, 7))), glyph)
        x += cw - 10 + random.randint(-3, 4)


def table(draw, rows, y, f_head, f_row, cols=(60, 520, 720, 900), row_h=46, value_font=None, value_fill="black", jitter=0, hand=None):
    for x, label in zip(cols, ["Test", "Result", "Unit", "Reference Range"]):
        draw.text((x, y), label, font=f_head, fill="black")
    y += row_h
    draw.line([(60, y - 8), (A4[0] - 60, y - 8)], fill="black", width=1)
    for name, value, unit, ref in rows:
        if isinstance(name, tuple):  # a test name printed over two lines
            draw.text((cols[0], y), name[0], font=f_row, fill="black")
            draw.text((cols[0], y + row_h - 12), name[1], font=f_row, fill="black")
        else:
            draw.text((cols[0], y), name, font=f_row, fill="black")
        dx, dy = (random.randint(-jitter, jitter), random.randint(-jitter, jitter)) if jitter else (0, 0)
        if hand is not None:
            handwrite(hand, value, cols[1] + dx, y - 12 + dy)
        else:
            draw.text((cols[1] + dx, y - 4 + dy), value, font=value_font or f_row, fill=value_fill)
        draw.text((cols[2], y), unit, font=f_row, fill="black")
        draw.text((cols[3], y), ref, font=f_row, fill="black")
        y += row_h * (2 if isinstance(name, tuple) else 1) - (12 if isinstance(name, tuple) else 0)
    return y


def footer(draw, f_text, y):
    draw.text((60, y + 40), "Pathologist: Dr. Demo Consultant (Fictional)", font=f_text, fill="black")
    draw.text((60, A4[1] - 70), FOOTER, font=f_text, fill="black")


# ---------------------------------------------------------------- 1. clean digital CBC: OCR only

def clean_cbc():
    img = Image.new("RGB", A4, "white")
    d = ImageDraw.Draw(img)
    patient = {"name": "Ahmed Demo Khan", "mr": "MR-000123", "age": "42 Y / Male", "cnic": "12345-1234567-1",
               "doctor": "Dr. Sample Physician", "phone": "0300-0000000", "date": "08/10/2026"}
    y = header(d, font("arialbd.ttf", 34), font("arial.ttf", 24), patient, "COMPLETE BLOOD COUNT (CBC)")
    rows = [
        ("Hemoglobin", "13.8", "g/dL", "13.0 - 17.0"),
        ("Hematocrit (HCT)", "41.2", "%", "40 - 50"),
        ("RBC Count", "4.92", "x10^6/uL", "4.5 - 5.5"),
        ("MCV", "84.6", "fL", "80 - 100"),
        ("MCH", "28.1", "pg", "27 - 33"),
        ("MCHC", "33.2", "g/dL", "32 - 36"),
        ("WBC Count", "7.4", "x10^3/uL", "4.0 - 11.0"),
        ("Neutrophils", "62", "%", "40 - 75"),
        ("Lymphocytes", "30", "%", "20 - 45"),
        ("Platelet Count", "245", "x10^3/uL", "150 - 450"),
    ]
    y = table(d, rows, y, font("arialbd.ttf", 26), font("arial.ttf", 26))
    footer(d, font("arial.ttf", 22), y)
    img.save(os.path.join(OUT, "1_clean_digital_cbc.png"))


# ---------------------------------------------------------------- 2. faded photocopy LFT/RFT: AI text clean-up

def faded_photocopy():
    img = Image.new("RGB", A4, "white")
    d = ImageDraw.Draw(img)
    patient = {"name": "Fatima Demo Bibi", "mr": "MR-000456", "age": "58 Y / Female", "cnic": "12345-7654321-2",
               "doctor": "Dr. Sample Physician", "phone": "0321-0000000", "date": "08/10/2026"}
    y = header(d, font("courbd.ttf", 32), font("cour.ttf", 22), patient, "LIVER & RENAL FUNCTION TESTS")
    rows = [
        ("Total Bilirubin", "1.0", "mg/dl", "0.1 - 1.2"),
        ("ALT (SGPT)", "108", "U/L", "7 - 56"),
        ("AST (SGOT)", "96", "U/L", "10 - 40"),
        (("Alkaline", "Phosphatase"), "210", "U/L", "44 - 147"),
        ("Albumin", "3.1", "g/dl", "3.5 - 5.0"),
        ("Urea", "40", "mg/dl", "15 - 45"),
        ("Creatinine", "1.10", "mg/dl", "0.6 - 1.1"),
        ("Uric Acid", "6.8", "mg/dl", "2.6 - 6.0"),
        ("Sodium", "131", "mmol/l", "135 - 145"),
        ("Potassium", "4.1", "mmol/l", "3.5 - 5.0"),
    ]
    y = table(d, rows, y, font("courbd.ttf", 24), font("cour.ttf", 25), row_h=44)
    footer(d, font("cour.ttf", 20), y)

    # photocopy look: grey toner, some blur, speckle noise, uneven fading, JPEG compression. Damaged enough
    # for OCR to make character mistakes, but still readable enough for it to find the table.
    arr = np.asarray(img.convert("L")).astype(np.float32)
    arr = cv2.GaussianBlur(arr, (0, 0), 1.1)
    arr = 255 - (255 - arr) * 0.78  # faded toner
    fade = np.tile(np.linspace(1.0, 0.86, arr.shape[1]), (arr.shape[0], 1))
    arr = 255 - (255 - arr) * fade
    arr += np.random.normal(0, 10, arr.shape)
    speckle = np.random.rand(*arr.shape) < 0.003
    arr[speckle] = 80
    arr = np.clip(arr, 0, 255).astype(np.uint8)
    arr = cv2.resize(arr, None, fx=0.72, fy=0.72, interpolation=cv2.INTER_AREA)  # a low-resolution scan
    Image.fromarray(arr).save(os.path.join(OUT, "2_faded_photocopy_lft_rft.jpg"), quality=40)


# ---------------------------------------------------------------- 3. phone photo, handwritten values: AI second reader

def phone_photo():
    paper = Image.new("RGB", A4, (247, 243, 232))
    d = ImageDraw.Draw(paper)
    patient = {"name": "Bilal Demo Ahmed", "mr": "MR-000789", "age": "27 Y / Male", "cnic": "12345-1112223-3",
               "doctor": "Dr. Sample Physician", "phone": "0333-0000000", "date": "08/10/2026"}
    y = header(d, font("arialbd.ttf", 34), font("arial.ttf", 24), patient, "FEVER PANEL (results written by hand)")
    rows = [
        ("Hemoglobin", "14.6", "g/dL", "13.0 - 17.0"),
        ("Hematocrit (HCT)", "49.5", "%", "40 - 50"),
        ("WBC Count", "3.1", "x10^3/uL", "4.0 - 11.0"),
        ("Platelet Count", "62", "x10^3/uL", "150 - 450"),
        ("Dengue NS1 Antigen", "Positive", "", "Negative"),
        ("ALT (SGPT)", "88", "U/L", "7 - 56"),
        ("CRP", "18", "mg/L", "< 5"),
    ]
    # the values are handwritten in light blue ink: every character a different size, tilt and baseline
    y = table(d, rows, y, font("arialbd.ttf", 26), font("arial.ttf", 26), row_h=58, jitter=8, hand=paper)
    footer(d, font("arial.ttf", 22), y)

    # photographed on a desk in poor light: strong keystone tilt, a slight shake, shadow from the phone,
    # a low-resolution phone camera and compression
    src = np.asarray(paper)[:, :, ::-1].copy()
    h, w = src.shape[:2]
    canvas_w, canvas_h = int(w * 1.22), int(h * 1.14)
    pts_src = np.float32([[0, 0], [w, 0], [w, h], [0, h]])
    pts_dst = np.float32([[170, 70], [w + 40, 190], [w + 170, h + 80], [30, h + 10]])
    warp = cv2.getPerspectiveTransform(pts_src, pts_dst)
    photo = cv2.warpPerspective(src, warp, (canvas_w, canvas_h), borderValue=(60, 66, 78)).astype(np.float32)
    yy, xx = np.mgrid[0:canvas_h, 0:canvas_w]
    shadow = 1.0 - 0.5 * np.clip((xx / canvas_w) * 1.3 - 0.3, 0, 1) * np.clip(yy / canvas_h + 0.25, 0, 1)
    photo *= (shadow * 0.9)[:, :, None]  # dim light overall
    shake = np.zeros((7, 7), np.float32)
    shake[3, :] = 1 / 7  # horizontal hand shake
    photo = cv2.filter2D(photo, -1, shake)
    photo += np.random.normal(0, 8, photo.shape)
    photo = np.clip(photo, 0, 255).astype(np.uint8)
    photo = cv2.resize(photo, None, fx=0.6, fy=0.6, interpolation=cv2.INTER_AREA)
    Image.fromarray(photo[:, :, ::-1]).save(os.path.join(OUT, "3_phone_photo_handwritten.jpg"), quality=60)


if __name__ == "__main__":
    clean_cbc()
    faded_photocopy()
    phone_photo()
    print("written to", OUT)
