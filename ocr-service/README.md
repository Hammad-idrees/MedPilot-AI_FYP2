# MedPilot OCR Service

Local service for **Report Digitalization & OCR**. It accepts JPG, PNG, WEBP, and PDF lab reports and returns draft structured results. Scanned pages use a local Ollama vision model first; PaddleOCR is an optional fallback or second reader. Digital PDFs use their embedded text. OCR output is not a diagnosis, and the receptionist must review it before the backend saves clinical results.

## Feature architecture and handoff

### Request and data flow

```text
Receptionist (React)
  -> authenticated Express API (role/patient validation, upload limits)
  -> Python FastAPI OCR service (/extract)
       -> digital PDF: embedded text -> deterministic parser
       -> scan/image: local Ollama vision -> validated structured rows
            -> on vision error: PaddleOCR fallback, if enabled
            -> after vision success: optional PaddleOCR cross-check
       -> return draft rows + reader/source metadata
  -> Express encrypts/stores a pending-review document and result rows
  -> receptionist checks the original, edits rows, and verifies
  -> Express calls OCR /evaluate again, persists the verified clinical report
  -> doctor-facing APIs expose verified reports only
```

The browser never calls Ollama or the OCR service directly. Express owns authentication, patient association, persistence, and the verified clinical write. The OCR service owns file parsing and draft extraction. `vision_reader.py` sends the scan to a local Ollama endpoint and validates a strict response schema; `lab_parser.py`/`evaluate_row` and backend clinical rules—not the model—derive test mapping and flags. No model confidence is fabricated: it is `null` for the vision reader. The receptionist is responsible for comparing extracted values to the source before verification.

### Implementation status

**Implemented**

- Local Ollama vision-first extraction for scanned images and scanned PDF pages; digital PDF text remains on the embedded-text path.
- Strict model response validation, local-endpoint restriction, disabled redirects/proxies, bounded image sizes and timeouts.
- Configurable PaddleOCR fallback for vision timeout, service/model failure, invalid output, and other handled reader errors. A disabled/unavailable pair returns an explicit service error.
- Optional PaddleOCR cross-check, default off for lower-memory machines. Disagreements and rows found by only one reader are shown in the receptionist UI.
- Engine, model, fallback and cross-check metadata persistence; reviewer edits retain per-row reader provenance.
- OCR environment examples, Docker Compose wiring, setup documentation, and mocked reader/persistence tests.

**Remaining work before calling the real-model workflow verified**

1. On a machine with Ollama and adequate free RAM, pull the configured model and run the actual OCR flow against the fictional samples in `samples/demo/`. Record latency, memory use, failure behavior, and row-level observations; do not infer accuracy from mocked tests.
2. Verify the optional Paddle fallback on its supported Python/platform and exercise it with Ollama stopped. Try cross-checking only on hardware with enough memory.
3. Before using this branch with a database, review the pending migration `backend/prisma/migrations/20261115160000_qwen_vision_ocr/` against that database's migration history, then have the database owner apply it with `npx prisma migrate deploy` from `backend/`. It has not been applied as part of this implementation.
4. Validate the Docker host-to-Ollama connection on the intended machine. If Ollama cannot be reached without exposing its API to an untrusted network, run the OCR service natively instead. Verify macOS Paddle availability separately; vision-only operation is supported when Paddle is disabled.

Tests currently cover mocked model responses/failures, parser/API behavior, backend metadata persistence, and frontend review display. They do **not** prove real-model OCR accuracy or CPU performance. This development machine has no Ollama installation and had under 1 GB free RAM during implementation; a real inference run was therefore intentionally not attempted.

### Key implementation files

| File | Responsibility |
|---|---|
| `vision_reader.py` | Ollama request, local URL policy, strict response validation, test mapping and deterministic row evaluation. |
| `reading_compare.py` | Matches vision/Paddle rows and records agreement, disagreement, vision-only, or Paddle-only status. |
| `app.py` | FastAPI endpoints, digital-PDF/scanned-page routing, reader fallback/cross-check, size limits and response metadata. |
| `lab_parser.py`, `catalog.py` | Existing OCR text parsing, canonical test matching, range/flag evaluation. |
| `backend/services/labReportService.js` | Backend-to-OCR calls, pending document persistence, reviewer verification and clinical report persistence. |
| `backend/prisma/schema.prisma` | Stored document engine/model/fallback/cross-check metadata and row provenance. |
| `frontend/src/pages/receptionist/reportDigitalization/` | Upload/review workflow, reader summary and cross-check presentation. |

## Reader flow and privacy

- Digital PDFs with a text layer are parsed locally without a vision model.
- Scanned PDF pages and images are sent to the configured Ollama server on the same machine by default (`http://127.0.0.1:11434`).
- Vision output is schema-validated. The service resolves known test names and re-derives result flags with the deterministic rule engine; it does not accept model-generated flags or invent an uncalibrated confidence score.
- If vision times out, is unavailable, or returns invalid content, PaddleOCR is used when enabled. If both are unavailable, the request fails explicitly.
- `OCR_CROSSCHECK_ENABLED=true` runs PaddleOCR after a successful vision read and marks rows as agreeing, disagreeing, vision-only, or OCR-only. It is off by default to conserve CPU and memory.
- The backend is the browser's only OCR endpoint. It stores the upload as a pending review document; verification re-evaluates edited values before clinical persistence.

No hosted OCR provider is used. Do not configure a remote `VISION_URL`; the service rejects non-local hosts to prevent patient reports from leaving the machine.

## Install Ollama and the model

Install Ollama for Windows or macOS from [ollama.com/download](https://ollama.com/download), start it, then download the small default model:

```powershell
ollama pull qwen2.5vl:3b
ollama list
```

The service defaults to this model, a 2048-token context, 1280-pixel maximum image side, and `keep_alive=0` so Ollama can unload the model after each request. These settings are conservative but CPU inference can still be slow. The model's OCR accuracy and latency have not been benchmarked for every report format; keep the human review step.

### Windows setup

Use Python 3.10 for the optional PaddlePaddle 2.6 fallback. The vision-only service can use a newer compatible Python, but Python 3.10 is the tested project version.

```powershell
cd ocr-service
py -3.10 -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements.txt
# Optional fallback/cross-check:
.\.venv\Scripts\python -m pip install -r requirements-paddle.txt
```

Run the API from the same PowerShell window after setting its configuration:

```powershell
$env:VISION_ENABLED = "true"
$env:VISION_URL = "http://127.0.0.1:11434"
$env:VISION_MODEL = "qwen2.5vl:3b"
$env:VISION_NUM_CTX = "8192"
$env:VISION_KEEP_ALIVE = "0"
$env:VISION_MAX_IMAGE_SIDE = "1280"
$env:PADDLEOCR_ENABLED = "true"
$env:OCR_CROSSCHECK_ENABLED = "false"
$env:OCR_API_KEY = "<same random secret as backend OCR_SERVICE_API_KEY>"
.\.venv\Scripts\python -m uvicorn app:app --host 127.0.0.1 --port 8002
```

Generate a shared service key with `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`. Set it as `OCR_API_KEY` in this terminal and `OCR_SERVICE_API_KEY` in `backend/.env`, then restart the backend. Keep the key private.
The `PADDLEOCR_ENABLED=true` setting requires the optional Paddle install above; if you skipped it, set this to `false` so an unavailable vision read fails clearly rather than attempting an uninstalled fallback.

Check the service at `http://127.0.0.1:8002/health`; check Ollama with `ollama list`. Health reports which readers are configured, not whether the selected model has been pulled.

### 8-GB Windows / older CPU settings

The Qwen 3B model is selected to reduce the load on modest computers, but model memory, operating-system use, and other running applications all compete for the same RAM. Close other memory-heavy apps before scanning. Keep `VISION_NUM_CTX=8192` (2048 truncates the reply because image tokens count against it), `VISION_KEEP_ALIVE=0`, `VISION_MAX_IMAGE_SIDE=1280`, and `OCR_CROSSCHECK_ENABLED=false`. Do not run Ollama and Paddle cross-checks together unless enough memory is available. If model inference is too slow or cannot fit, the Paddle fallback is available on Python 3.10, but it also needs several GB of memory. No real-model run has been verified on every machine.

### macOS

Install Ollama and pull `qwen2.5vl:3b` as above. Install `requirements.txt` for the Python service. PaddlePaddle CPU support is platform-dependent; if Paddle cannot be installed, do not install the optional Paddle requirements and set `PADDLEOCR_ENABLED=false`. Digital PDFs and successful local vision reads continue to work; a failed vision read returns a clear error instead of empty success data.

### Docker Compose

The Compose OCR profile installs PaddleOCR and exposes the service only on loopback. Ollama must also be running locally and reachable by the container; set `VISION_URL=http://host.docker.internal:11434` in the root `.env`. Do not expose Ollama to an untrusted network. If the host's Ollama listener cannot be reached safely from Docker, run the OCR service natively instead. Configure `OCR_API_KEY` in root `.env`; Compose passes it to the OCR service and backend.

## Endpoints

- `GET /health` — reader configuration and service status; no secret required.
- `POST /extract` — multipart `file`, optional `sex` (`MALE`/`FEMALE`). Returns metadata, rows, source/engine, model and fallback information, cross-check status, reader confidence when available (null for vision), and PDF page counts. Scanned image and PDF inputs are size-checked; requests that exceed the queue limit receive `503` with `Retry-After`.
- `POST /evaluate` — `{ "rows": [...], "sex": ... }`. Re-derives names, ranges, and flags for receptionist-edited values. Malformed numeric values are rejected with `422`.

When `OCR_API_KEY` is set, `/extract` and `/evaluate` require the same value in the `X-OCR-Key` header. Keep the service bound to localhost unless its network access is deliberately secured.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `VISION_ENABLED` | `true` | Try local Ollama first for scanned pages/images. |
| `VISION_URL` | `http://127.0.0.1:11434` | Local Ollama endpoint; non-local hosts are refused. |
| `VISION_MODEL` | `qwen2.5vl:3b` | Ollama model tag. |
| `VISION_TIMEOUT_SECONDS` | `240` | Maximum wait for a vision response. |
| `VISION_NUM_CTX` | `8192` | Ollama context size. |
| `VISION_KEEP_ALIVE` | `0` | How long Ollama retains the model after a request. |
| `VISION_MAX_IMAGE_SIDE` | `1280` | Maximum image dimension sent to Ollama. |
| `PADDLEOCR_ENABLED` | `true` | Enable the optional fallback and cross-check reader. |
| `OCR_CROSSCHECK_ENABLED` | `false` | Run PaddleOCR after vision succeeds. |
| `OCR_DET_LIMIT_SIDE` | `1024` | Paddle text-detection resolution. |
| `OCR_PDF_DPI` | `220` | Initial render resolution for scanned PDF pages. |
| `OCR_MAX_PDF_PAGES` | `5` | Maximum PDF pages read per upload. |
| `OCR_MAX_PIXELS` | `40000000` | Image decode and PDF render pixel limit. |
| `OCR_MAX_WAITING` | `2` | Number of scans allowed to wait behind the active scan. |
| `OCR_API_KEY` | unset | Shared secret required by `/extract` and `/evaluate`. |

For Docker, set `VISION_URL` to `http://host.docker.internal:11434` in the root `.env`; native Windows uses `http://127.0.0.1:11434`.

## Tests

```powershell
cd ocr-service
py -3.10 -m pip install -r requirements-dev.txt
py -3.10 -m pytest -q
```

Tests replace Ollama and PaddleOCR with controlled responses; they do not download or benchmark model weights.
