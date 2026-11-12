"""The chest X-ray network and its Grad-CAM, kept apart from heatmap.py so that module can be tested without PyTorch."""
from __future__ import annotations

import math
import os
import threading
from pathlib import Path

import numpy as np

WEIGHTS = "densenet121-res224-all"
CGROUP_CPU_MAX = Path("/sys/fs/cgroup/cpu.max")


def usable_cpus(cgroup_v2: str | None, host_cpus: int) -> int:
    """CPUs this process may really use: the container's quota (`cpus: 2` is "200000 100000") or, with none, the host's cores.

    PyTorch sizes its thread pool from the host's cores and knows nothing of the quota; six threads sharing two CPUs of
    quota were measured at 15 s per scan against 2 s with two threads.
    """
    try:
        quota, period = (cgroup_v2 or "").split()[:2]
        if quota != "max":
            return max(1, min(host_cpus, math.ceil(int(quota) / int(period))))
    except (ValueError, ZeroDivisionError):
        pass
    return host_cpus


def torch_threads() -> int:
    """`XRAY_TORCH_THREADS` if it is a positive number, otherwise what the container's CPU quota allows."""
    try:
        wanted = int(os.environ.get("XRAY_TORCH_THREADS", ""))
        if wanted >= 1:
            return wanted
    except ValueError:
        pass
    try:
        cgroup = CGROUP_CPU_MAX.read_text()
    except OSError:
        cgroup = None
    return usable_cpus(cgroup, os.cpu_count() or 1)


class XrayModel:
    """torchxrayvision DenseNet-121 (trained on NIH, PadChest, CheXpert, MIMIC-CXR and others) on CPU.

    One request at a time: Grad-CAM needs gradients through the shared network, so calls are serialised with a lock.
    """

    def __init__(self) -> None:
        import torch
        import torchxrayvision as xrv

        torch.set_num_threads(torch_threads())
        self._torch = torch
        self._net = xrv.models.DenseNet(weights=WEIGHTS)
        self._net.eval()
        self.pathologies: list[str] = list(self._net.pathologies)
        self.name = f"torchxrayvision DenseNet-121 ({WEIGHTS})"
        self._lock = threading.Lock()

    def forward(self, x: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        """Scores for x of shape (1, 224, 224): (probabilities, raw logits), each aligned with `pathologies`."""
        torch = self._torch
        with self._lock, torch.no_grad():
            tensor = torch.from_numpy(x)[None]
            probabilities = self._net(tensor)[0].numpy()
            logits = self._net.classifier(self._net.features2(tensor))[0].numpy()
        return probabilities, logits

    def cam_for(self, x: np.ndarray, index: int) -> np.ndarray:
        """Grad-CAM for one finding: the last feature maps weighted by how much each raises that finding's logit."""
        torch = self._torch
        functional = torch.nn.functional
        with self._lock, torch.enable_grad():
            tensor = torch.from_numpy(x)[None]
            features = self._net.features(tensor)
            features.retain_grad()
            pooled = functional.adaptive_avg_pool2d(functional.relu(features), (1, 1)).flatten(1)
            logit = self._net.classifier(pooled)[0, index]
            self._net.zero_grad()
            logit.backward()
            weights = features.grad[0].mean(dim=(1, 2))
            cam = functional.relu((weights[:, None, None] * functional.relu(features[0])).sum(0))
            return cam.detach().numpy()
