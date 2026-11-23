#!/bin/bash
# Local OCR service launcher (vision only; Paddle off on macOS)
cd "$(dirname "$0")"
set -a; source .env.local; set +a
source .venv/bin/activate
VISION_ENABLED=true VISION_URL=http://127.0.0.1:11434 VISION_MODEL=qwen2.5vl:3b \
VISION_NUM_CTX=8192 VISION_KEEP_ALIVE=0 PADDLEOCR_ENABLED=false OCR_CROSSCHECK_ENABLED=false \
exec python -m uvicorn app:app --host 127.0.0.1 --port 8002
