"""Train the risk models from the CSVs in data/raw and write them to models/.

Run from the ai-engine folder:  python training/train.py
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from risk_engine.training import MODEL_DIR, train_all  # noqa: E402


def main() -> None:
    cards = train_all()
    for condition, card in cards.items():
        best = card["cross_validation"][card["selected_model"]]
        after = card["reliability"]["after"]
        print(
            f"{condition:9s} n={card['rows']:5d}  {card['selected_model']:20s} "
            f"nested AUC {card['nested_auc']:.3f} (+/-{card['nested_auc_std']:.3f})  "
            f"selection AUC {best['auc']:.3f}  Brier {after['brier']:.3f}  cal. slope {after['calibrationSlope']:.2f}  "
            f"calibration {card['reliability']['calibrator']['method']}"
        )
        check = card["crossCheck"]
        print(
            f"  cross-check {check['label']}: n={check['rows']}  {check['selected_model']}  "
            f"AUC {check['nested_auc']:.3f}  Brier {check['reliability']['after']['brier']:.3f}"
        )
        for line in card["externalValidationSummary"]:
            print(f"  external: {line['test']}: {line['result']}")
    print(f"Saved to {MODEL_DIR}")


if __name__ == "__main__":
    main()
