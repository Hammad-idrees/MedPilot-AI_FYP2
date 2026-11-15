# OCR demo reports

These are three **fictional** reports with invented patient details. Recreate them with `make_demo_reports.py` and use them only for local testing.

| File | What it demonstrates |
|---|---|
| `1_clean_digital_cbc.png` | A crisp printed CBC image. The local vision model should extract the visible rows; the receptionist still checks each result. |
| `2_faded_photocopy_lft_rft.jpg` | A faded, noisy report with multi-line test names. Use it to review row grouping and, if enabled, vision/PaddleOCR differences. |
| `3_phone_photo_handwritten.jpg` | A tilted, dim report with handwritten values and ambiguous marks. Treat it as a difficult scan; compare every output to the source rather than relying on either reader. |

Older demo notes described Claude-assisted cleanup and quoted results from that workflow. They do not measure the current local Qwen vision reader and should not be used as accuracy claims. Current model accuracy and latency have not been benchmarked for these reports.

Suggested demo order: 1 → 2 → 3. Show the reader method, review any cross-check disagreements, and verify values against the original image before saving.
