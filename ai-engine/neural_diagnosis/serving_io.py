"""Loading the trained ensemble from checkpoints (shared by calibrate.py and the API service)."""
from __future__ import annotations

from pathlib import Path

import torch

from .model import DiagnosisNet

CKPT = Path(__file__).resolve().parent / "checkpoints"


def load_nets(ckpt: Path, device: str = "cpu") -> list[DiagnosisNet]:
    nets = []
    for f in sorted(ckpt.glob("net*.pt")):
        blob = torch.load(f, map_location=device)
        c = blob["cfg"]
        net = DiagnosisNet(c["n_features"], c["n_groups"], torch.zeros(c["n_features"], dtype=torch.long),
                           n_diseases=c["n_diseases"], d=c["d"], heads=c["heads"], layers=c["layers"],
                           latent=c["latent"], ff=c["ff"], dropout=c["dropout"]).to(device)
        net.load_state_dict(blob["state"])
        net.eval()
        nets.append(net)
    return nets
