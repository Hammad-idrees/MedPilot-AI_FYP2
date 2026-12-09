"""TabPFN-3 as a live ensemble member (research mode, DIAGNOSIS_TABPFN=1).

TabPFN runs on a Modal L4 GPU (cloud/tabpfn_modal.py, class TabPFNService) with the same 20,000 training cases as
context that the offline comparison used, so its live predictions match the ones the ensemble was calibrated on.

Licence: TabPFN-3 weights are non-commercial, research and evaluation only (TABPFN-3 License v1.0). Research mode is
for this project's experiments and demos; it must not be offered to end users or as a hosted service.

Every call has a hard wait limit (TIMEOUT_S). If TabPFN does not answer in time (its GPU is starting, Modal is down,
the app is not deployed), TabPFNUnavailable is raised and the service answers with the normal ensemble instead.
A call that timed out keeps running, so the GPU it started is warm for the next diagnosis.

Off by default: TabPFN takes about 18 s per call even on a warm L4 (measured 2026-12-06), about 40 s per diagnosis,
so it is evaluated offline (tabpfn_ensemble_report.json). To switch research mode ON for a demo:
    python -m modal deploy cloud/tabpfn_modal.py                       # free while idle
    engine:  DIAGNOSIS_TABPFN=1  DIAGNOSIS_TABPFN_TIMEOUT_S=60
    backend: DIAGNOSIS_TIMEOUT_MS=120000                               # the backend's wait for a diagnosis
OFF: start the engine without DIAGNOSIS_TABPFN (and `modal app stop medpilot-tabpfn`).
"""
from __future__ import annotations

import os
from collections import OrderedDict

import numpy as np

APP_NAME = "medpilot-tabpfn"
CLASS_NAME = "TabPFNService"
TIMEOUT_S = float(os.environ.get("DIAGNOSIS_TABPFN_TIMEOUT_S", "10"))
CACHE_SIZE = 256


class TabPFNUnavailable(RuntimeError):
    pass


class RemoteTabPFN:
    """predict(X) -> raw (untempered) probabilities over the 30 diseases, rows in X's order."""

    def __init__(self, timeout_s: float = TIMEOUT_S) -> None:
        self.timeout_s = timeout_s
        self._remote = None

    def _service(self):
        if self._remote is None:
            try:
                import modal

                self._remote = modal.Cls.from_name(APP_NAME, CLASS_NAME)()
            except Exception as error:  # not installed, not logged in, or the app is not deployed
                raise TabPFNUnavailable(f"TabPFN on Modal is not available: {error}") from error
        return self._remote

    def predict(self, X: np.ndarray) -> np.ndarray:
        try:
            call = self._service().predict.spawn(np.asarray(X, dtype=np.float32))
            return np.asarray(call.get(timeout=self.timeout_s), dtype=float)
        except TabPFNUnavailable:
            raise
        except Exception as error:  # timeout (GPU starting), lookup failure, remote error
            name = type(error).__name__
            hint = " (its GPU is probably starting: try again in a minute)" if "Timeout" in name else ""
            raise TabPFNUnavailable(f"TabPFN did not answer within {self.timeout_s:.0f} s{hint}: {name}") from error


class TabPFNMember:
    """Tempered TabPFN probabilities with a small cache, so a batch fetched once serves the per-symptom explanations."""

    def __init__(self, remote, temperature: float, n_classes: int) -> None:
        self.remote, self.temperature, self.n_classes = remote, temperature, n_classes
        self._cache: OrderedDict[bytes, np.ndarray] = OrderedDict()

    def prefetch(self, X: np.ndarray) -> None:
        missing = [row for row in np.asarray(X, dtype=np.float32) if row.tobytes() not in self._cache]
        if not missing:
            return
        p = self.remote.predict(np.vstack(missing))
        for row, probs in zip(missing, p):
            self._store(row.tobytes(), probs)

    def _store(self, key: bytes, probs: np.ndarray) -> None:
        self._cache[key] = probs
        self._cache.move_to_end(key)
        while len(self._cache) > CACHE_SIZE:
            self._cache.popitem(last=False)

    def predict_proba(self, X: np.ndarray) -> np.ndarray:
        from .metrics import temper

        X = np.asarray(X, dtype=np.float32)
        self.prefetch(X)
        raw = np.vstack([self._cache[row.tobytes()] for row in X])
        return temper(np.clip(raw, 1e-9, 1), self.temperature)
