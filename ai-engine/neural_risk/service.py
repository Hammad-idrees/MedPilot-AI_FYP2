"""Serving wrapper for the monotone multi-head risk network (lazy load, CPU, missing values as in training)."""
from __future__ import annotations

import json
import logging
import threading
from pathlib import Path

import numpy as np
import torch

from .data import allowed_mask, sign_matrix
from .ensemble import StackedRiskNet
from .model import MonotoneRiskNet

logger = logging.getLogger("medpilot.neural_risk")
ARTIFACTS = Path(__file__).resolve().parent / "artifacts"
LOG_FEATURES = ("fastingGlucose", "serumGlucose", "creatinine", "urea", "acr")

STATEMENT = ("These are screening scores for PREVALENT disease (does the person already have the condition, as in the "
             "NHANES survey it was trained on). They are not forecasts of future disease, not a diagnosis, and the "
             "model was trained on US adults in 2011-2014.")


class ArtifactsMissing(RuntimeError):
    """Raised when the saved network or its calibration file is missing or unreadable (HTTP 503)."""


class NeuralRiskService:
    def __init__(self, directory: Path = ARTIFACTS) -> None:
        self.dir = Path(directory)
        self._lock = threading.Lock()
        self._net: MonotoneRiskNet | StackedRiskNet | None = None
        self._cfg: dict | None = None
        self.error: str | None = None

    def _load(self) -> None:
        with self._lock:
            if self._net is not None:
                return
            weights, serving = self.dir / "risk_model.pt", self.dir / "serving.json"
            if not weights.exists() or not serving.exists():
                raise ArtifactsMissing("Neural risk artifacts are missing (neural_risk/artifacts/risk_model.pt and serving.json). "
                                       "Produce them with: python -m neural_risk.export (about one minute on CPU; see neural_risk/ENDPOINTS.md).")
            try:
                cfg = json.loads(serving.read_text(encoding="utf-8"))
                blob = torch.load(weights, map_location="cpu")
                if blob.get("kind") == "stacked_ensemble":  # full-spec artifact: E members, probabilities averaged
                    net = StackedRiskNet(allowed_mask(), sign_matrix(), list(range(int(blob["members"]))), hidden=int(blob["hidden"]), init_scale=blob.get("init_scale", 0.05))
                else:  # quick-run artifact: a single network
                    net = MonotoneRiskNet(allowed_mask(), sign_matrix(), init_scale=blob.get("init_scale", 0.05))
                net.load_state_dict(blob["state"])
                net.eval()
                torch.set_num_threads(2)
            except Exception as error:  # noqa: BLE001 - corrupt artifacts become 503, not a stack trace
                logger.warning("neural risk artifacts unreadable: %s", error)
                raise ArtifactsMissing(f"Neural risk artifacts could not be read ({type(error).__name__}).") from error
            self._cfg, self._net = cfg, net

    @property
    def ready(self) -> bool:
        try:
            self._load()
            return True
        except ArtifactsMissing as error:
            self.error = str(error)
            return False

    def _vector(self, values: dict[str, float | None]) -> tuple[np.ndarray, list[str]]:
        sc = self._cfg["scaler"]
        x, imputed = [], []
        for name in self._cfg["features"]:
            v = values.get(name)
            if v is None:
                v, _ = sc["medians"][name], imputed.append(name)
            if name in LOG_FEATURES:
                v = float(np.log1p(max(float(v), 0.0)))
            x.append((float(v) - sc["mean"][name]) / sc["std"][name])
        return np.asarray([x], dtype=np.float32), imputed

    def predict(self, values: dict[str, float | None]) -> dict:
        self._load()
        cfg = self._cfg
        x, imputed = self._vector(values)
        with torch.inference_mode():
            out = torch.sigmoid(self._net(torch.as_tensor(x)))
            p = (out.mean(dim=0) if isinstance(self._net, StackedRiskNet) else out).numpy()[0]
        heads = {}
        for k, head in enumerate(cfg["heads"]):
            prob, q = float(p[k]), cfg["conformal_thresholds"][head]
            members = [label for label, ok in (("present", (1 - prob) <= q), ("absent", prob <= q)) if ok]
            used = [f for f in cfg["features"] if f not in cfg["excluded"][head]]
            heads[head] = {
                "probability": round(prob, 6),
                "conformalSet": members,
                "conformalAlpha": cfg["alpha"],
                "inputsUsed": [f for f in used if f not in imputed],
                "inputsImputed": [f for f in used if f in imputed],
            }
        return {"heads": heads, "statement": STATEMENT,
                "model": {"type": cfg.get("model_type", "monotone multi-head additive network"), "trainedOn": cfg["trained_on"],
                          "calibration": cfg["calibration_source"], "nCalibration": cfg["n_calibration"],
                          "imputation": "missing measurements are replaced by the training-set median"}}
