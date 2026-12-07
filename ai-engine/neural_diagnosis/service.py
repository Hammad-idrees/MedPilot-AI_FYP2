"""Serving wrapper: lazy-loaded ensemble + calibration, one patient state in, probabilities/set/next question out."""
from __future__ import annotations

import json
import logging
import threading
from pathlib import Path

import numpy as np
import torch

from .data import age_bin
from .interview import greedy_pick
from .model import Ensemble
from .serving_io import CKPT, load_nets

logger = logging.getLogger("medpilot.neural_diagnosis")
SERVING_FILE = "serving.json"


class ArtifactsMissing(RuntimeError):
    """The trained networks or the calibration file are not present or unreadable (HTTP 503, never a made-up result)."""


class InvalidState(ValueError):
    """The request names an evidence code the model does not know (HTTP 422)."""


class NeuralDiagnosisService:
    def __init__(self, ckpt: Path = CKPT) -> None:
        self.ckpt = Path(ckpt)
        self._lock = threading.Lock()
        self._ens: Ensemble | None = None
        self._cfg: dict | None = None
        self.error: str | None = None

    def _load(self) -> None:
        with self._lock:
            if self._ens is not None:
                return
            serving = self.ckpt / SERVING_FILE
            if not serving.exists() or not list(self.ckpt.glob("net*.pt")):
                raise ArtifactsMissing(
                    "Neural diagnosis artifacts are missing (checkpoints/net*.pt and checkpoints/serving.json). "
                    "Produce them with: python -m neural_diagnosis.train --k 3 --epochs 10, then "
                    "python -m neural_diagnosis.calibrate (see neural_diagnosis/ENDPOINTS.md).")
            try:
                cfg = json.loads(serving.read_text(encoding="utf-8"))
                torch.set_num_threads(2)
                ens = Ensemble(load_nets(self.ckpt, "cpu"), cfg["temperature"])
            except Exception as error:  # noqa: BLE001 - a corrupt file must surface as 503, not a stack trace
                logger.warning("neural diagnosis artifacts unreadable: %s", error)
                raise ArtifactsMissing(f"Neural diagnosis artifacts could not be read ({type(error).__name__}).") from error
            cfg["index"] = {f: i for i, f in enumerate(cfg["features"])}
            self._cfg, self._ens = cfg, ens

    @property
    def ready(self) -> bool:
        try:
            self._load()
            return True
        except ArtifactsMissing as error:
            self.error = str(error)
            return False

    def info(self) -> dict:
        self._load()
        c = self._cfg
        return {"networks": len(self._ens.nets), "diseases": len(c["diseases"]), "vocabulary": len(c["features"]),
                "temperature": c["temperature"], "alpha": c["alpha"], "tau": c["tau"], "qMax": c["q_max"],
                "calibrationDate": c.get("date")}

    def _describe(self, code: str) -> dict:
        e = self._cfg["evidence"].get(code, {})
        return {"code": code, "question": e.get("question"), "value": e.get("value")}

    def predict(self, age: float, sex: str, initial: str, answers: dict[str, bool]) -> dict:
        self._load()
        c, ens = self._cfg, self._ens
        idx = c["index"]
        unknown = sorted({k for k in [initial, *answers] if k not in idx})
        if unknown:
            raise InvalidState("Unknown evidence code(s): " + ", ".join(u[:40] for u in unknown[:5]))
        n_feat = len(c["features"])
        S = torch.zeros(1, n_feat, dtype=torch.bool)
        V = torch.zeros(1, n_feat, dtype=torch.long)
        S[0, idx[initial]], V[0, idx[initial]] = True, 1
        asked = 0
        for code, present in answers.items():
            if code == initial:
                continue
            S[0, idx[code]], V[0, idx[code]] = True, int(bool(present))
            asked += 1
        a = torch.as_tensor(age_bin(np.array([age])))
        s = torch.as_tensor([1 if sex.upper().startswith("M") else 0])
        p, u = ens.probs(S, V, a, s)
        p = p[0].numpy()
        names = c["diseases"]
        order = np.argsort(-p)
        q = np.array([np.inf if t is None else t for t in c["thresholds"]])
        in_set = (1.0 - p) <= q
        added = False
        if not in_set.any():  # same rule as the evaluation: an empty set gets the top disease
            in_set[order[0]], added = True, True
        diff = [int(i) for i in order if in_set[i]]

        def entry(i: int) -> dict:
            return {"disease": names[i], "probability": round(float(p[i]), 6), "severity": c["severity"][i]}

        # stopping rule: posterior confidence or question budget only; the conformal thresholds play no part
        if float(p[order[0]]) >= c["tau"]:
            nxt, reason = None, "confident"
        elif asked >= c["q_max"] or bool(S.all()):
            nxt, reason = None, "question_limit"
        else:
            q_idx = int(greedy_pick(ens, S, V, a, s)[0])
            nxt, reason = {**self._describe(c["features"][q_idx]), "method": "greedy_expected_information_gain"}, "continue"
        return {
            "probabilities": {"top": [entry(int(i)) for i in order[:5]],
                              "all": {names[i]: round(float(p[i]), 6) for i in range(len(names))}},
            "differential": {"alpha": c["alpha"], "method": "class-conditional split conformal", "list": [entry(i) for i in diff],
                             "size": len(diff), "topDiseaseAddedBecauseListWasEmpty": added,
                             "alwaysListed": c["always_listed"]},
            "ensembleDisagreement": round(float(u[0]), 6),
            "nextQuestion": nxt, "stopReason": reason, "questionsAnswered": asked,
            "model": {"networks": len(ens.nets), "temperature": c["temperature"], "tau": c["tau"], "qMax": c["q_max"]},
        }
