# MedPilot X-ray screening service

Local service for **Module 6, FR2: highlight suspected abnormalities in X-ray images**. It scores a chest X-ray for 18 findings
(including pneumonia, nodule, cardiomegaly and effusion, the ones the project report names) and draws a Grad-CAM heat map
for one of them. It runs on CPU; no GPU or Colab is needed.

- **Model:** torchxrayvision DenseNet-121 (`densenet121-res224-all`), trained on several public chest X-ray datasets.
  The weights (about 30 MB) are downloaded while the Docker image is built.
- **Heat map:** Grad-CAM on the last convolutional layer, for the highest-scoring finding that has any positive evidence in the
  image (or the finding you ask for). The overlay is the square, centre-cropped image at 512 px. If nothing in the image raised any
  finding's score the map is blank and the response says so (`heatmap_blank`); a blank map does not mean the image is normal.
- **Research aid only.** The scores are the model's calibrated outputs (0.5 is its operating point), not the probability that a
  patient has the disease, and nothing was validated on local patients. The response always carries a disclaimer and the page shows it.
  The written findings still come from the external MedGemma service (`XRAY_AI_URL`); this service adds the scores and the map next to them.

## Run

```bash
docker compose --profile xray up --build        # needs XRAY_API_KEY in .env; the image is about 2 GB (PyTorch)
# and in .env:  XRAY_HEATMAP_URL=http://xray-service:8003
```

Without Docker (Python 3.12):

```bash
cd xray-service
pip install --index-url https://download.pytorch.org/whl/cpu "torch>=2.3,<3" "torchvision>=0.18,<1"
pip install -r requirements.txt
uvicorn app:app --port 8003
```

and set `XRAY_HEATMAP_URL=http://localhost:8003` (and `XRAY_HEATMAP_API_KEY`) in `backend/.env`.

## API

`POST /heatmap` (multipart: `file`, optional `finding`) returns `pathology_scores` (0 to 1), `top_findings`, `target`, `heatmap` (PNG data URL),
`heatmap_blank`, `model`, `disclaimer`, `elapsedMs`. Errors: `422` unreadable or too small image, `413` over 15 MB, `401` bad key.
`GET /health` is open. With `XRAY_API_KEY` set, `/heatmap` needs the header `X-Xray-Key` (constant-time comparison); with no key the
service is open and logs a warning, which is only acceptable on a developer's machine. The container refuses to start without a key.

The backend (`services/xrayHeatmapService.js`) checks every field of the answer before it reaches a browser and shows the scores as percentages.
If either this service or MedGemma is down the doctor still gets the other, with a plain warning.

## Hardening

- The key and the declared upload size are checked **before** the body is parsed; no key means no upload is read. The service refuses to start without a key of at least 32
  characters (`XRAY_ALLOW_NO_KEY=1` on a developer's machine only). No interactive API docs are served.
- Images: PNG, JPEG, TIFF, WEBP or BMP only, at most 25 megapixels (checked from the header, before any pixel is decoded), shortest side at least 64 px, 15 MB. EXIF
  orientation is applied and metadata is dropped; the overlay is re-encoded.
- The network runs on a worker thread, one scan at a time, with at most 3 waiting (then `503`), so `/health` is never stalled and a pile-up cannot build.
- **Weights are unpickled by PyTorch**, which can run code, so the Dockerfile downloads the file, **checks its SHA-256**, and only then loads it; a different file fails the
  build. The base image is pinned by digest and the Python packages by exact version. A hashed lock file (`pip-compile --generate-hashes`) would be the next step.
- Compose: read-only filesystem with a scratch `/tmp`, all capabilities dropped, `no-new-privileges`, 3 GB / 2 CPUs / 256 processes, port on `127.0.0.1` only.
- **No TLS between the backend and this service**: the image and the key travel in plain HTTP. That is acceptable on one host's compose network; if the service moves to another host,
  put it behind HTTPS (the TLS proxy profile shows how) before pointing `XRAY_HEATMAP_URL` at it.

## Tests

```bash
pip install --index-url https://download.pytorch.org/whl/cpu torch torchvision && pip install -r requirements-dev.txt
python -m pytest -q          # the real-model tests are skipped when PyTorch is not installed
```

Measured on CPU in the container (limited to 2 CPUs): about 2 s for a full analysis including Grad-CAM (the report's budget is 15 s).
PyTorch sizes its thread pool from the host's cores, not the container's CPU quota; on a 12-core host with `cpus: 2` that made one scan take 15 to 27 s.
The service now sets the thread count from the quota (`cpu.max`); `XRAY_TORCH_THREADS` overrides it.
