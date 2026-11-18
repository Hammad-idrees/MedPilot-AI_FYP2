# Plan: Qwen2.5-VL as the primary lab-report reader, PaddleOCR as fallback

Branch: `feature/ocr-improvements` · Scope: OCR module only (Report Digitalization)

## 1. Background

The OCR service currently uses **PaddleOCR (PP-OCRv4, English)** on CPU, followed by a rule-based parser
(`lab_parser.py`, `catalog.py`) that extracts test, value, unit and reference range and flags each result as
normal / low / high. An optional Claude-based "AI reader" can be switched on per scan.

Findings so far:

- The service's 108 unit tests pass (they replace the OCR engine with a stub).
- Live PaddleOCR hangs during text detection on Apple Silicon macOS; it needs Docker, Linux or Colab.
- Earlier demo measurements (`samples/demo/README.md`): clean printed reports are read correctly, but faded
  copies and phone photos produce serious errors: dropped decimals (Hct 49.5 read as 495), misread digits,
  and a positive dengue NS1 read as "Negative".

## 2. Approach

```
upload ──► Qwen2.5-VL 3B (local, Ollama) ──► JSON rows ──► schema check ──► rule engine (flags)
              │ disabled / unreachable / timeout / invalid output
              ▼
          PaddleOCR + rule parser (existing path)

cross-check: PaddleOCR also reads the page; rows where the two values differ are flagged for review
```

- **Primary:** Qwen2.5-VL 3B, an open-source vision-language model, run locally through Ollama.
- **Fallback:** the existing PaddleOCR pipeline, unchanged.
- **Cross-check:** disagreement between the two readers is shown to the reviewer.
- **Flags** stay with the rule engine (`/evaluate`); the model never decides normal / low / high.
- **Claude is removed from the OCR path**: no per-scan cost, no patient data leaves the system.
  (Claude stays in other modules such as diagnosis; they are out of scope.)

## 3. Why

| Concern | Decision |
|---|---|
| Accuracy on faded, tilted, handwritten reports | Vision-language models read layout and context, not only characters |
| Training | Not needed: the model is pre-trained for documents. LoRA fine-tuning only if Phase 4 shows it is required |
| Size | 3B quantized is about 3 GB download, 4-6 GB RAM, similar to PaddleOCR |
| Hardware | Runs on an Apple Silicon laptop (built-in GPU via Ollama); a server benefits from a small GPU |
| Privacy | Fully local, nothing sent to a third party |
| Reliability | PaddleOCR fallback and cross-check guard against the model inventing digits |

## 4. Phases

### Phase 1: Remove Claude from OCR and set up the model
- Backend: delete `services/ocrAiService.js` and `withAiReading()` in `services/labReportService.js`;
  drop the `aiMode` option from `extractReport()`; remove `OCR_AI_DISABLED` from `.env.example`.
- Frontend: remove `AiReaderChoice.jsx` and `AiReadingSummary.jsx` from the receptionist page; update
  `features/labReports/services/labReportsService.js`.
- OCR service: remove the `ai` form field and `_ai_input()` from `app.py` (keep `redact.py` for possible reuse).
- Install Ollama, pull `qwen2.5vl:3b`; add env vars `VISION_ENABLED`, `VISION_URL`, `VISION_MODEL`,
  `VISION_TIMEOUT`; document setup in `README.md`.

**Done when:** the app works with PaddleOCR only, no Claude references remain in OCR, and Qwen answers a manual call.

### Phase 2: Build the vision reader
- New `vision_reader.py` with `read_report(image) -> rows | error`.
- Prompt: extract only the results table as JSON (test, value, unit, range, lab flag); mark unreadable
  values instead of guessing.
- Validate the output with Pydantic (bad JSON, missing fields and invalid numbers are rejected).
- Prepare images (resize to the model's limit; render PDF pages with the existing `_render()`).
- Pass rows through `catalog.py` (name matching) and `evaluate_row()` (flags).

**Done when:** the three demo reports are read correctly by a manual run.

### Phase 3: Primary / fallback flow and cross-check
- `/extract`: digital PDFs keep using the text layer; images and scanned PDFs go to vision first, then
  PaddleOCR on any failure (disabled, unreachable, timeout, invalid output).
- Cross-check each row: `crossCheck: agree | disagree | vision_only`, with `ocrValue` on disagreement.
- Per-row `source: vision | ocr | pdf-text`; top-level `engine` and fallback reason.
- Backend and Prisma: store `source` and `crossCheck` (reuse or rename the existing `source`, `aiCheck`,
  `aiValue` fields).
- Frontend: highlight disagreeing rows in the review table.
- Keep the one-scan-at-a-time queue and `503` limit; the vision timeout keeps the total within budget.

**Done when:** a scan works end to end from the receptionist page, and stopping Ollama falls back to PaddleOCR.

### Phase 4: Testing and evaluation
- Unit tests (vision model stubbed): schema validation, every fallback trigger, cross-check logic, flags
  still from the rule engine.
- Update or remove the old AI-reader tests (`aiReader.test.jsx`, backend lab-report tests); add tests for
  the new fields.
- Benchmark `benchmark/run.py` on 20-50 labelled reports (synthetic from `make_demo_reports.py` plus real or
  realistic scans). Engines: PaddleOCR only, Qwen 3B, Qwen 3B + cross-check (optionally PaddleOCR-VL 0.9B
  and Qwen 7B).
- Metrics: field accuracy (name, value, unit, range), flag accuracy, character error rate, seconds per
  page, peak RAM.
- Fallback drills: Ollama stopped, forced timeout, corrupted output.
- Run PaddleOCR in Docker, Linux or Colab (it hangs on macOS).

**Done when:** a results table and short write-up exist, with a decision: keep 3B, move to 7B, or fine-tune.

## 5. Risks

| Risk | Mitigation |
|---|---|
| Model invents or changes digits | PaddleOCR cross-check, reviewer confirmation, rule-engine flags |
| Slow on CPU-only servers | Use Apple Silicon GPU or a small server GPU; timeout falls back to PaddleOCR |
| PaddleOCR hangs on macOS | Test the fallback in Docker, Linux or Colab |
| Too few labelled reports to prove accuracy | Combine synthetic reports with real or realistic scans |
