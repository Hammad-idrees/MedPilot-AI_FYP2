FROM python:3.12-slim

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY risk_engine ./risk_engine
COPY diagnosis_engine ./diagnosis_engine
COPY training ./training
COPY data ./data
COPY app.py .

# Models are trained while the image is built, so they always match the library versions inside it.
# The diagnosis model's full evaluation takes a few minutes.
RUN python training/train.py \
  && python training/train_diagnosis.py \
  && useradd --create-home app \
  && chown -R app:app /app
USER app

EXPOSE 8000
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8000"]
