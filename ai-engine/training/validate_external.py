"""Write docs/ML_VALIDATION_REPORT.md from the trained models' cards.

Run from the ai-engine folder after training:  python training/validate_external.py
Add --retrain to train into a temporary folder first (a few minutes) instead of reading models/model_cards.json.
"""
import argparse
import json
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from risk_engine.prevalence import kidney_crude_comparison, prevalence_table  # noqa: E402
from risk_engine.report import build_report  # noqa: E402
from risk_engine.training import MODEL_DIR, train_all  # noqa: E402

REPORT = Path(__file__).resolve().parent.parent.parent / "docs" / "ML_VALIDATION_REPORT.md"
KP_RESULTS = Path(__file__).resolve().parent.parent / "data" / "external" / "kp_iphs_sanity.json"  # written by training/kp_iphs_sanity.py


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--retrain", action="store_true", help="train fresh models in a temporary folder and report on them")
    parser.add_argument("--output", type=Path, default=REPORT)
    args = parser.parse_args()

    if args.retrain:
        with tempfile.TemporaryDirectory() as folder:
            cards = train_all(Path(folder))
    else:
        cards = json.loads((MODEL_DIR / "model_cards.json").read_text(encoding="utf-8"))
    args.output.write_text(build_report(cards, prevalence_table(), kidney_crude_comparison(), json.loads(KP_RESULTS.read_text(encoding="utf-8")) if KP_RESULTS.exists() else None), encoding="utf-8")
    print(f"Wrote {args.output}")
    for condition, card in cards.items():
        for source in (card, card["crossCheck"]):
            for item in source["externalValidationSummary"]:
                print(f"{item['test']}: {item['result']}")


if __name__ == "__main__":
    main()
