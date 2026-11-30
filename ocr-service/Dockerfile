# PaddlePaddle 2.6 does not support Python 3.13; 3.10 is the version the service is developed on.
FROM python:3.10-slim

# OpenCV and Paddle need these shared libraries, which the slim image leaves out.
RUN apt-get update \
  && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 libgomp1 \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .
COPY requirements-paddle.txt .
RUN pip install --no-cache-dir -r requirements-paddle.txt

COPY app.py auth.py catalog.py lab_parser.py plausibility.py preprocess.py reading_compare.py vision_reader.py ./

# The OCR models (about 15 MB) download on first start into the home folder; the compose file keeps them in a volume.
# The models folder must exist in the image owned by app: a new named volume copies its owner from here, and without it the volume is root-owned and the download fails.
RUN useradd --create-home app && mkdir -p /home/app/.paddleocr && chown -R app:app /app /home/app/.paddleocr
USER app

EXPOSE 8002
# A container serving patient documents never starts without its key (the compose file cannot require it, see there).
CMD ["sh", "-c", "[ -n \"$OCR_API_KEY\" ] || { echo 'OCR_API_KEY is not set: refusing to start without it (see .env.example)' >&2; exit 1; }; exec uvicorn app:app --host 0.0.0.0 --port 8002"]
