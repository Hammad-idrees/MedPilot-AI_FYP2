# Base image pinned by digest (python:3.12-slim as built and tested).
FROM python:3.12-slim@sha256:dddfd7e07f9d15aeeca61529320492139d21cac7f0070c00609243e51e4e0016

WORKDIR /app

# CPU-only PyTorch first, so that torchxrayvision finds it already installed and does not pull the CUDA build.
RUN pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu "torch==2.14.1" "torchvision==0.29.1"
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app.py auth.py heatmap.py xray_model.py ./
RUN useradd --create-home app && chown -R app:app /app
USER app

# The weights (about 28 MB) are fetched while the image is built, so the running container never needs the network.
# torchxrayvision loads them with pickle, which can run code, so the file must be exactly the one that was tested: it is
# downloaded first (get_weights does not unpickle), its SHA-256 is checked, and only then is it loaded. A different file fails
# the build. To move to newer weights, download them once, read the new hash, and change it here.
ARG WEIGHTS_SHA256=56524913dd16a906422e8d8b66a7a5c46be1d82eb7ac012d8103776f1aa68899
RUN python -c "import hashlib, sys; from torchxrayvision import models; p = models.get_weights('densenet121-res224-all', None); h = hashlib.sha256(open(p, 'rb').read()).hexdigest(); sys.exit(0 if h == '$WEIGHTS_SHA256' else 'weights checksum mismatch: ' + h)" \
  && python -c "import torchxrayvision as xrv; xrv.models.DenseNet(weights='densenet121-res224-all')"

EXPOSE 8003
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8003"]
