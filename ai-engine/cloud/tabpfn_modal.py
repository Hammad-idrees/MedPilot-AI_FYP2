"""TabPFN-3 on Modal: an offline comparison model for Diagnosis 2.0 Phase 5 (not used live in the app).

TabPFN is a pretrained "foundation model" for tables: it reads the training cases as context and predicts in one
forward pass, without training. TabPFN-3 handles up to 160 classes (we have 30) and up to 1M rows.

Budget: one L4 GPU call with a hard 40-minute timeout; the container stops when the call returns. The weights are
cached in the Modal volume (medpilot-hf-cache) so a second run does not download them again.
Licence: TabPFN-3 weights are for research/evaluation only (tabpfn-3-license-v1.0): fine for this comparison, not for
production use.

Needs a Modal secret named "tabpfn" holding TABPFN_TOKEN (a Prior Labs API key whose account accepted the TabPFN-3
licence at https://platform.priorlabs.ai/account/licenses).

Run from the ai-engine folder:
    python -m modal run cloud/tabpfn_modal.py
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
