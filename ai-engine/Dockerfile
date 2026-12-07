FROM python:3.12-slim

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
# The neural diagnosis and neural risk models run on CPU PyTorch (app.py imports them at start-up). The CPU wheel avoids the multi-GB CUDA download.
RUN pip install --no-cache-dir "torch>=2.6,<3" --extra-index-url https://download.pytorch.org/whl/cpu

COPY risk_engine ./risk_engine
COPY diagnosis_engine ./diagnosis_engine
COPY diagnosis_v2 ./diagnosis_v2
COPY rag ./rag
COPY training ./training
COPY data ./data
# Neural models: code plus the saved serving artifacts. Without checkpoints/ and artifacts/ the two /predict/neural-* routes answer 503.
# (.dockerignore keeps out the other checkpoint sets, quick-run artifacts and result tables.)
COPY neural_diagnosis ./neural_diagnosis
COPY neural_risk ./neural_risk
COPY app.py .

# Fail the build rather than ship an image whose neural endpoints would always answer 503.
RUN test -s neural_diagnosis/checkpoints/serving.json && test -s neural_diagnosis/checkpoints/net0.pt \
  && test -s neural_risk/artifacts/serving.json && test -s neural_risk/artifacts/risk_model.pt

# Models are trained while the image is built, so they always match the library versions inside it.
# The diagnosis model's full evaluation takes a few minutes.
RUN python training/train.py \
  && python training/train_diagnosis.py \
  && useradd --create-home app \
  && chown -R app:app /app
USER app

EXPOSE 8000
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8000"]
