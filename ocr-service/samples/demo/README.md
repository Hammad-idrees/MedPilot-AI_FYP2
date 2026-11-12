# OCR demo reports

Three **fictional** lab reports (invented patient, CNIC, phone and laboratory), one for each reading option on the
Report Digitalization page. Recreate them with `make_demo_reports.py`.

| File | Use with | What it shows |
|---|---|---|
| `1_clean_digital_cbc.png` | **OCR only** | A crisp printed CBC. Plain OCR reads all 10 results correctly (confidence 87-99%) in a few seconds, at no cost. |
| `2_faded_photocopy_lft_rft.jpg` | **OCR + AI text clean-up** | A faded, noisy photocopy in a typewriter font. OCR finds every row but garbles names ("ASTSGOT)") and cuts the two-line "Alkaline Phosphatase" to "Alkaline". The AI clean-up confirms all 10 values, corrects the 2 names and explains the unit and range misreads it fixed. No image is sent. |
| `3_phone_photo_handwritten.jpg` | **OCR + AI second reader** | A tilted, dim phone photo with handwritten values. OCR drops decimal points (Hct **495**), misreads digits (ALT 86, CRP 16) and reads the **positive** dengue NS1 as **"Negative"** (from the reference column). The AI second reader flags all four with its own reading (49.5, 88, 18, Positive) and leaves out the haemoglobin it could not read with confidence instead of guessing. |

Results measured on 8 October 2026 with PaddleOCR (CPU) and Claude Sonnet 5.5. The AI only received the results
table: the patient block, header and footer were blacked out first (`ocr-service/redact.py`).

Suggested demo order: 1 → OCR only (it is enough), 2 → text clean-up (cheap fix of OCR errors), 3 → OCR only first
to show the dangerous misreads, then the second reader to show them caught.
