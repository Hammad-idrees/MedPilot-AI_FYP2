"""Builds the Diagnosis 2.0 dataset (30 diseases) into data/processed/diagnosis_v2/.

Run from the ai-engine folder:
    python training/build_diagnosis_v2_data.py --download   # first time: fetch the DDXPlus splits (~180 MB, checked by MD5)
    python training/build_diagnosis_v2_data.py              # rebuild (about a minute)
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from diagnosis_v2.data.build import OUT_DIR, RAW_DIR, build, download_ddxplus  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--download", action="store_true", help="download the DDXPlus splits that are missing")
    args = parser.parse_args()
    if args.download:
        download_ddxplus(RAW_DIR / "ddxplus")
    _, summary = build()
    print(json.dumps({"cases": summary["cases"], "quality": summary["quality"]}, indent=2))
    print(f"\n{'disease':<18}{'train':>7}{'valid':>7}{'test':>7}  sources")
    for disease, row in summary["per_disease"].items():
        print(f"{disease:<18}{row['train']:>7}{row['validate']:>7}{row['test']:>7}  {row['by_source']}")
    print(f"\nwritten to {OUT_DIR}")


if __name__ == "__main__":
    main()
