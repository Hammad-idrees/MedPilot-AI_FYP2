"""Smoke test for Modal (cloud compute used for Diagnosis 2.0 training and serving).

Run from the ai-engine folder:
    python -m modal run cloud/modal_smoke_test.py            # CPU only: checks login and image build (cost: well under $0.01)
    python -m modal run cloud/modal_smoke_test.py --gpu      # also a T4 GPU check, capped at 2 minutes (about $0.01)

Budget rules: the smallest GPU, short timeouts, no warm containers kept, nothing deployed (modal run stops
everything when the script ends).
"""
import modal

app = modal.App("medpilot-smoke-test")

# A tiny image: no deep-learning packages, so it builds in seconds
cpu_image = modal.Image.debian_slim(python_version="3.12")
# The GPU check only needs nvidia-smi, which Modal provides on GPU containers
gpu_image = modal.Image.debian_slim(python_version="3.12")


@app.function(image=cpu_image, timeout=60, cpu=0.25, memory=256)
def cpu_check() -> dict:
    import os
    import platform

    return {"python": platform.python_version(), "machine": platform.machine(), "cpus_visible": os.cpu_count()}


@app.function(image=gpu_image, gpu="T4", timeout=120)
def gpu_check() -> str:
    import subprocess

    return subprocess.run(["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader"],
                          capture_output=True, text=True, check=True).stdout.strip()


@app.local_entrypoint()
def main(gpu: bool = False) -> None:
    print("CPU check:", cpu_check.remote())
    if gpu:
        print("GPU check:", gpu_check.remote())
    else:
        print("GPU check skipped (add --gpu to run it).")
