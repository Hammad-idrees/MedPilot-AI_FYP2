"""TabPFN-3 on Modal for Diagnosis 2.0: the offline comparison (Phase 5) and the research-mode ensemble member.

TabPFN is a pretrained "foundation model" for tables: it reads the training cases as context and predicts in one
forward pass, without training. TabPFN-3 handles up to 160 classes (we have 30) and up to 1M rows.

Licence: TabPFN-3 weights are non-commercial, research/evaluation only (TABPFN-3 License v1.0). Fine for this
project's comparison and research-mode demos; not for end users, production or a hosted service.

Needs a Modal secret named "tabpfn" holding TABPFN_TOKEN (a Prior Labs API key whose account accepted the TabPFN-3
licence at https://platform.priorlabs.ai/account/licenses). Weights are cached in the Modal volume medpilot-hf-cache.

Run from the ai-engine folder:
    python -m modal run cloud/tabpfn_modal.py                 # offline comparison (one L4 call, 40-min hard limit)
    python -m modal run cloud/tabpfn_modal.py::calibrate      # research mode: upload the context cases and predict the
                                                              # cut-down calibration cases (one short L4 run)
    python -m modal deploy cloud/tabpfn_modal.py              # research mode: TabPFNService for the engine (free when idle)

Budget (research mode): the L4 container stops 5 minutes after the last diagnosis (scaledown_window); every call has
a 10-minute hard limit.

Speed, measured 2026-12-06: about 18 s per call with a warm container, whatever the batch size (TabPFN reads the 20,000
context cases on every prediction; fit_mode="fit_with_cache" made no difference). A research-mode diagnosis needs two
calls (the case, then the leave-one-out explanations), so about 40 s. That is why TabPFN is used offline and research
mode is off by default (see diagnosis_v2/models/tabpfn_remote.py for how to switch it on for a demo).
"""
from __future__ import annotations

import time

import modal

app = modal.App("medpilot-tabpfn")
volume = modal.Volume.from_name("medpilot-hf-cache", create_if_missing=True)
image = (
    modal.Image.debian_slim(python_version="3.12")
    .pip_install("torch==2.6.0", "tabpfn>=10.3", "numpy<2.3")
    .env({"TABPFN_NO_BROWSER": "1", "TABPFN_MODEL_CACHE_DIR": "/cache/tabpfn"})
)
CONTEXT_ROWS = 20_000  # training cases given to TabPFN as context: every real case + a balanced sample of the rest
CONTEXT_FILE = "/tabpfn/diagnosis_v2_context.npz"   # in the volume (mounted at /cache)
N_CLASSES = 30


@app.cls(image=image, gpu="L4", volumes={"/cache": volume}, secrets=[modal.Secret.from_name("tabpfn")], timeout=600,
         scaledown_window=300)
class TabPFNService:
    """Research mode: TabPFN-3 fitted once per container on the same context as the offline comparison."""

    @modal.enter()
    def load(self) -> None:
        import numpy as np
        from tabpfn import TabPFNClassifier
        from tabpfn.constants import ModelVersion

        data = np.load("/cache" + CONTEXT_FILE)
        self.clf = TabPFNClassifier.create_default_for_version(ModelVersion.V3, device="cuda")
        self.clf.fit(data["X"], data["y"])
        self.classes = np.asarray(self.clf.classes_)

    @modal.method()
    def predict(self, X):
        """Raw probabilities over all 30 diseases (columns in DISEASE_IDS order)."""
        import numpy as np

        p = self.clf.predict_proba(np.asarray(X, dtype=np.float32))
        full = np.zeros((len(p), N_CLASSES))
        full[:, self.classes] = p
        return full


def _context():
    import sys
    from pathlib import Path

    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    from diagnosis_v2.models.eval_tabpfn import context_sample
    from diagnosis_v2.models.train_core import load, xy

    frames = load()
    X, y = xy(context_sample(frames["train"], CONTEXT_ROWS))
    return frames, X.astype("float32"), y


@app.local_entrypoint()
def calibrate() -> None:
    """Uploads the context cases, then predicts the real validation and test cases cut to 2 and 3 symptoms."""
    import tempfile
    from pathlib import Path

    import numpy as np

    frames, X, y = _context()  # also puts the ai-engine folder on the import path
    from diagnosis_v2.models.core import to_matrix
    from diagnosis_v2.models.train_core import MODEL_DIR, REAL
    from diagnosis_v2.models.train_phase3 import reduced_cases

    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "context.npz"
        np.savez_compressed(path, X=X, y=y)
        with volume.batch_upload(force=True) as batch:
            batch.put_file(str(path), CONTEXT_FILE)
    print(f"context uploaded: {len(y)} cases")

    blocks, out = [], {}
    for split, seed in (("validate", 11), ("test", 12)):  # the seeds train_phase3 uses for the same cut copies
        frame = frames[split][frames[split]["source"].isin(REAL)]
        _, cuts = reduced_cases(frame, seed)
        for k in (2, 3):
            blocks.append((f"{split}_{k}", to_matrix(cuts[k])))
    X_all = np.vstack([b for _, b in blocks])
    print(f"predicting {len(X_all)} cut-down calibration cases on an L4")
    p = TabPFNService().predict.remote(X_all)
    start = 0
    for name, block in blocks:
        out[name] = p[start:start + len(block)]
        start += len(block)
    np.savez_compressed(MODEL_DIR / "tabpfn_cut_predictions.npz", **out)
    print(f"saved {MODEL_DIR / 'tabpfn_cut_predictions.npz'}")


@app.function(image=image, gpu="L4", volumes={"/cache": volume}, secrets=[modal.Secret.from_name("tabpfn")], timeout=2400)
def predict(X_train, y_train, X_validate, X_test) -> dict:
    import numpy as np
    from tabpfn import TabPFNClassifier
    from tabpfn.constants import ModelVersion

    started = time.time()
    clf = TabPFNClassifier.create_default_for_version(ModelVersion.V3, device="cuda")
    clf.fit(X_train, y_train)
    volume.commit()  # keep the downloaded weights for next time
    fitted = time.time()
    p_validate = clf.predict_proba(X_validate)
    p_test = clf.predict_proba(X_test)
    return {"classes": np.asarray(clf.classes_).tolist(), "validate_p": p_validate, "test_p": p_test,
            "fit_seconds": round(fitted - started, 1), "predict_seconds": round(time.time() - fitted, 1)}


@app.local_entrypoint()
def main() -> None:
    import sys
    from pathlib import Path

    import numpy as np

    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    from diagnosis_v2.models.eval_tabpfn import context_sample, evaluate, save_predictions
    from diagnosis_v2.models.train_core import load, xy

    frames = load()
    train = context_sample(frames["train"], CONTEXT_ROWS)
    (X_tr, y_tr), (X_va, _), (X_te, _) = xy(train), xy(frames["validate"]), xy(frames["test"])
    print(f"TabPFN-3 on an L4: context {len(y_tr)} cases, predicting {len(X_va)} validation + {len(X_te)} test cases")
    out = predict.remote(X_tr.astype(np.float32), y_tr, X_va.astype(np.float32), X_te.astype(np.float32))
    print(f"fit {out['fit_seconds']} s, predict {out['predict_seconds']} s")
    save_predictions(out)
    report = evaluate()
    for name, groups in report["test"].items():
        print(f"  {name:<14} " + "  ".join(f"{g}: top1 {m['top1_accuracy']:.3f}" for g, m in groups.items()))
    print(f"  weights with TabPFN: {report['weights_with_tabpfn']}")
    print(f"  McNemar TabPFN vs XGBoost: {report['mcnemar_tabpfn_vs_xgboost']}")
