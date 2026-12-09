# Diagnosis 2.0: testing

## Automated tests

Run from the folder shown. None of them call Modal or train models; tests that need the trained models are skipped
when the models are missing.

| Test file | What it checks |
|---|---|
| `ai-engine/tests/test_diagnosis_v2_data.py` | Disease and symptom lists, DDXPlus mapping (no unmapped code), splits, synthetic patients only in training |
| `ai-engine/tests/test_diagnosis_v2_pipeline.py` | The stages connect; the v1 adapter reproduces the first model |
| `ai-engine/tests/test_diagnosis_v2_core.py` | XGBoost core model loads and predicts; metrics |
| `ai-engine/tests/test_diagnosis_v2_phase3.py` | Age/sex/season priors and conformal answer sets |
| `ai-engine/tests/test_diagnosis_v2_questions.py` | Information-gain question choice and stopping rule |
| `ai-engine/tests/test_diagnosis_v2_ensemble.py` | Ensemble members, weights, agreement |
| `ai-engine/tests/test_diagnosis_v2_llm.py` | MedGemma extraction checks (quotes, one symptom per phrase), reviewer, JSON repair; fake model |
| `ai-engine/tests/test_diagnosis_v2_evidence_review.py` | Evidence search, reviewer/sceptic/judge, only supported sentences kept; fake model and library |
| `ai-engine/tests/test_diagnosis_v2_api.py` | `/v2/predict/diagnosis` and `/v2/diagnosis/review` endpoints |
| `ai-engine/tests/test_diagnosis_v2_tabpfn.py` | TabPFN research mode: joins the ensemble, falls back when unavailable, off by default; fake TabPFN |
| `backend/tests/diagnosisV2.test.js` | Backend calls v2 by default, falls back to v1, sends no identifiers, checks the evidence review |
| `backend/tests/diseaseKnowledge.test.js` | Disease information exists for exactly the 30 diseases; diagnosis names match |

```
cd ai-engine && python -m pytest tests/test_diagnosis_v2_*.py
cd backend && npx jest tests/diagnosisV2.test.js tests/diseaseKnowledge.test.js tests/localDiagnosis.test.js tests/localDiagnosisReport.test.js
```

## Manual test on the doctor's page

Start PostgreSQL, the backend (port 5000), the frontend (port 5173) and the AI engine (port 8000). Log in as the demo
doctor and open **Clinical Support**; choose any patient, enter a case and press **Run diagnosis**. These results were
seen on 2026-12-05:

| Case | Chief complaint | Symptoms | Expected |
|---|---|---|---|
| Dengue | Fever for 4 days | high fever, rash, joint pain, pain behind the eyes (vitals: Temp 102.6 F) | Dengue fever 99%, answer set of one disease, all 3 models agree |
| Vague | Fever | headache | Uncertain: answer set of 9 diseases, "Ask next" question (runny nose), don't miss: dengue, typhoid, malaria; answering Yes/No re-runs the model |
| Heart attack | Chest pain | chest pain spreading to left arm, sweating, shortness of breath | Acute coronary syndrome 96%, emergency, don't miss: stable angina, pneumonia |

**Evidence review:** press **Run evidence review**. It needs the MedGemma app deployed on Modal
(`modal deploy cloud/medgemma_modal.py`); the first review after a pause waits for the GPU to start (1-2 min for 4B,
about 6.5 min for 27B). Each review costs Modal credit. A confident, safe case (like the dengue case above) is not
reviewed by design and says so.

Screenshots of these screens can be taken for the report appendix.
