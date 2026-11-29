# Feature: OCR / Report Digitalization (Qwen vision primary, PaddleOCR fallback)

Branch: `feature/ocr-improvements` · Last updated: 2026-11-16

## 1. Status: implemented and benchmarked on synthetic data (see benchmark/WRITEUP.md)

| Area | State |
|---|---|
| Claude removed from the OCR path | Done |
| Vision reader (Qwen2.5-VL 3B via Ollama) | Done, unit-tested with the model stubbed |
| Primary / fallback flow | Done, unit-tested |
| PaddleOCR cross-check | Done, off by default (`OCR_CROSSCHECK_ENABLED=false`) |
| Backend + Prisma migration + frontend review UI | Done |
| Benchmark harness + 30 labelled synthetic reports (`benchmark/make_synthetic.py`) | Done; Qwen 3B scored 180/180 synthetic and 27/27 demo rows |
| Fallback drills over real HTTP (`test_fallback_drills.py`) | Done: Ollama stopped, timeout, corrupted output |
| Real Qwen run, benchmark numbers, write-up | Done (`benchmark/WRITEUP.md`); PaddleOCR baseline and real scans still missing |

Tests (2026-11-18): OCR service 137 passed; backend 1081 passed (24 suites skipped); frontend 316 passed (31 files).

## 2. Work done

1. **Removed Claude from OCR.** Deleted `backend/services/ocrAiService.js`, `backend/utils/ocrCompare.js`,
   `AiReaderChoice.jsx`, `AiReadingSummary.jsx`, and the old AI-reader tests. No per-scan cost, no patient data leaves the system.
2. **Vision reader** `ocr-service/vision_reader.py`: sends page images to a local Ollama server and validates the reply.
3. **Primary/fallback flow** in `ocr-service/app.py` (`_run_scan`): digital PDFs use the text layer; images and scanned
   PDFs go to vision first, then PaddleOCR on any vision failure.
4. **Cross-check** `ocr-service/reading_compare.py`: compares vision rows with PaddleOCR rows.
5. **Backend + DB:** `labReportService.js` stores engine, model, fallback reason, per-row cross-check; Prisma migration
   `20261115160000_qwen_vision_ocr` renames/drops the old AI columns and adds the new ones.
6. **Frontend:** `OcrEngineSummary.jsx` (which reader was used and why), `ExtractedResultsTable.jsx` highlights disagreements.
7. **Config/docs:** `.env.example`, `backend/.env.example`, `docker-compose.yml`, `ocr-service/README.md`, `docs/RUN_LOCALLY.md`.
8. **Benchmark harness** (`ocr-service/benchmark/`): `run.py`, `metrics.py`, `labels.json` (3 demo reports),
   tested by `test_benchmark_metrics.py`.

## 3. Full workflow

```
Receptionist uploads report
  -> backend (labReportController/labReportService) -> POST ocr-service /extract
      validate size (15 MB) / pixel cap / queue (one scan at a time, extra waiters -> 503)
      PDF?  _pdf_pages: embedded text kept (source "pdf-text"); scanned pages rendered to images
      images -> vision_reader.read_report()  (Qwen2.5-VL 3B, Ollama /api/chat, JSON-schema output)
          ok   -> rows tagged source "vision"
                  if OCR_CROSSCHECK_ENABLED: PaddleOCR also reads -> compare_readings()
                       crossCheck = agree | disagree (+ocrValue) | vision_only | ocr_only | unchecked
          fail (disabled / unavailable / timeout / invalid_output / ...) -> fallbackReason set
                  -> PaddleOCR + rule parser (source "ocr")   [503 if PaddleOCR is disabled or also fails]
      every row -> evaluate_row(): normal / low / high from the rule engine (never from the model)
  <- JSON: rows, metadata, engine, visionModel, fallbackReason, crossCheckStatus, confidence
  -> backend saves LabDocument / LabDocumentResult
  -> frontend review table: receptionist confirms or corrects, highlighted disagreements, then verifies
```

## 4. Important code

| Where | What it does |
|---|---|
| `vision_reader.read_report(images, sex)` | Main entry: config check, image encoding, Ollama call, validation, flag derivation |
| `VisionRow / VisionMetadata / VisionResponse` (Pydantic, `extra="forbid"`) | Reject bad JSON, extra fields, malformed numbers; the same schema is sent to Ollama as `format` |
| `vision_reader._chat_url()` | Only loopback / `host.docker.internal` URLs allowed (no patient data to remote hosts); http only |
| `_NoRedirectHandler` + `ProxyHandler({})` | Refuses redirects and proxies so images cannot be forwarded elsewhere |
| `_encode_image()` | RGB, resize to `VISION_MAX_IMAGE_SIDE` (1280), JPEG base64 |
| `VisionReaderError(reason)` | Carries the fallback reason (`disabled`, `timeout`, `unavailable`, `invalid_output`, `non_local_url`, ...) |
| Prompt in `read_report` | Extract only the results table; copy as printed; return empty value rather than guess; no diagnosis |
| `catalog.match_test / canonical_name` | Maps names to canonical test codes |
| `lab_parser.evaluate_row, compute_status, read_value, value_problem` | Rule engine: flags, qualifiers (`<`, `>`), numeric validation |
| `lab_parser.parse_report / parse_line / build_lines` | PaddleOCR word boxes -> rows (fallback path) |
| `app._run_scan` | Orchestrates text layer, vision, fallback, cross-check; builds the response |
| `app._paddle_read`, `_ocr_image`, `_render` | PaddleOCR path and PDF page rendering |
| `reading_compare.compare_readings` | Cross-check statuses; numeric tolerance 0.5% / 0.01 |
| `app.extract` | Upload checks, queue limit (`MAX_WAITING`), runs scan in a worker thread |
| `auth.require_service_key` | Service key header on `/extract` and `/evaluate` |
| `benchmark/metrics.score_report` | Name/value/unit/range accuracy and value character error rate |

Settings: `VISION_ENABLED`, `VISION_URL`, `VISION_MODEL` (qwen2.5vl:3b), `VISION_TIMEOUT_SECONDS` (240),
`VISION_KEEP_ALIVE`, `VISION_NUM_CTX` (8192), `VISION_MAX_IMAGE_SIDE` (1280), `OCR_CROSSCHECK_ENABLED`, `PADDLEOCR_ENABLED`.

Built with: FastAPI, Pydantic, Pillow, OpenCV, PyMuPDF, PaddleOCR (fallback), Ollama + Qwen2.5-VL 3B,
Node/Express + Prisma (PostgreSQL), React + Vitest, pytest, Jest.

## 5. Remaining work

1. End-to-end check from the receptionist page with Ollama running, then stopped (service-level drills already pass).
2. PaddleOCR-only and cross-check benchmark runs in Docker, Linux or Colab (hangs on Apple Silicon macOS).
3. Benchmark on 20+ real, de-identified scans; the synthetic set is too easy to settle 3B vs 7B vs fine-tuning.
