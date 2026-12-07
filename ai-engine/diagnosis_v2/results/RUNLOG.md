# Run log - Diagnosis 2.0 pipeline, 2026-12-05

Host: HP Victus, Windows 11. Python 3.12.10 (`ai-engine\.venv`), xgboost 3.4.1, scikit-learn 1.9.1, numpy 2.5.5, pandas 2.3.3, pyarrow 26.0.1,
joblib 1.6.0, pytest 9.2.0, torch 2.14.1+cu126 (not used by this pipeline; XGBoost ran on CPU with default threads).
Working directory `C:\Users\maazb\MedPilot-AI_FYP\ai-engine`, branch `feat/tls-verification`. Nothing committed, pushed or branch-switched.
Each command was run as `.venv\Scripts\python.exe -I <script>`; output in `logs/`.

| # | command | wall time | result |
|---|---|---|---|
| 1 | `training/build_diagnosis_v2_data.py --download` | 1 m 05 s (incl. download) | OK. Downloaded only `release_train_patients.zip` (140.9 MB) and `release_validate_patients.zip` (18.7 MB) into `data/raw/ddxplus/` (the code MD5-checks them). Built 60,256 / 5,838 / 18,754 cases. |
| 2 | `training/train_diagnosis_v2.py` | 2 m 54 s (script: 170.1 s) | OK |
| 3 | `training/train_diagnosis_v2_ensemble.py` (ensemble entry point) | 14 s (script: 9.0 s) | OK |
| 4 | `training/fit_diagnosis_v2_phase3.py` | 7 s | OK (used `ensemble.joblib`, which existed by then) |
| 5 | `training/eval_diagnosis_v2_questions.py` | 15 s (script: 10.7 s) | OK (ensemble) |
| 6 | `python -m pytest tests/test_diagnosis_v2_*.py -q -p no:cacheprovider` | 24 s | 111 passed, 1 failed (`modal` not installed; cloud test) |

Order note: steps were run in the requested order (ensemble before phase 3). Phase 3 and phase 4 therefore fitted on the ensemble, not the XGBoost core alone;
the core-only table in RESULTS.md comes from step 2's report.

Failures / code changes: none, and no source files were modified. Generated artefacts (`data/processed/diagnosis_v2/`, `models/diagnosis_v2/`,
`data/raw/ddxplus/*.zip`) do not appear in `git status`, so they are git-ignored; this `diagnosis_v2/results/` folder is the only new thing.

Skipped by instruction (cloud / keys): `ai-engine/cloud/`, `diagnosis_v2/llm/`, `diagnosis_v2/models/eval_tabpfn.py`. Nothing other than the two DDXPlus zips was downloaded.

Files copied here: `core_report.json`, `phase3_report.json`, `phase4_report.json`, `phase5_report.json`, `conformal.json`, `context.json`, `questioning.json`,
`data_summary.json` (= `data/processed/diagnosis_v2/summary.json`).
