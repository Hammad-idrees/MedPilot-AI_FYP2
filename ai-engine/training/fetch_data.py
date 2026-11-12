"""Download the public training datasets once and store them as small CSV files.

Sources (all via OpenML, which mirrors the UCI / NIDDK originals):
  diabetes       Pima Indians Diabetes, 768 rows   (OpenML name 'diabetes', version 1)
  heart          Heart disease (statlog), 270 rows (OpenML name 'heart-statlog', version 1)
  kidney         Chronic kidney disease, 400 rows  (OpenML data id 42972)

Run from the ai-engine folder:  python training/fetch_data.py
"""
import json
import warnings
from pathlib import Path

from sklearn.datasets import fetch_openml

warnings.filterwarnings("ignore")

RAW_DIR = Path(__file__).resolve().parent.parent / "data" / "raw"

DATASETS = {
    "diabetes": {"name": "diabetes", "version": 1},
    "heart": {"name": "heart-statlog", "version": 1},
    "kidney": {"data_id": 42972},
}


def main() -> None:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    provenance = {}
    for key, query in DATASETS.items():
        dataset = fetch_openml(as_frame=True, parser="auto", data_home=str(RAW_DIR / ".cache"), **query)
        frame = dataset.frame
        path = RAW_DIR / f"{key}.csv"
        frame.to_csv(path, index=False)
        provenance[key] = {
            "openml_name": dataset.details.get("name"),
            "openml_id": dataset.details.get("id"),
            "rows": int(frame.shape[0]),
            "columns": list(frame.columns),
            "license": dataset.details.get("licence"),
            "url": dataset.details.get("url"),
        }
        print(f"{key}: {frame.shape[0]} rows -> {path.name}")

    (RAW_DIR / "PROVENANCE.json").write_text(json.dumps(provenance, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
