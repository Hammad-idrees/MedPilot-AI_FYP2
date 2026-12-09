# Diagnosis 2.0: material for the project report

Everything needed to write the Diagnosis 2.0 part of the report: what was built, why, how it was tested, the
results, and the limitations. Built and measured between 2026-12-04 and 2026-12-05.

| In this folder | What it is |
|---|---|
| `README.md` | This document |
| `tables/ALL_TABLES.md` | All result tables (12), ready to copy |
| `tables/t*.csv` | The same tables as CSV (for LaTeX `csvsimple`/`pgfplotstable`, or Excel) |
| `figures/*.png` | Accuracy vs questions, reliability diagram, model agreement |
| `TESTING.md` | Automated tests and manual test cases on the doctor's page |
| `TABPFN.md` | TabPFN-3: how it was implemented, results, impact on the system, licence |
| `make_tables.py` | Rebuilds the tables and figures from the result files |

**Where the numbers come from.** Every number here and in `tables/` comes from the result files in
`ai-engine/models/diagnosis_v2/*.json`, written by the training scripts. If you need a number that is not here, take
it from those files, not from memory. The file and key are given next to each result below.

---

## 1. What Diagnosis 2.0 is (one paragraph for the report)

Diagnosis 2.0 replaces the first diagnosis model (one XGBoost model, 19 diseases) with a hybrid system for 30 diseases
common in Pakistan. **Statistics calculate the probabilities; language models never change them.** A calibrated
ensemble of three models ranks the diseases from the symptoms; age, sex and season adjust the result; laboratory
results update it; a conformal "answer set" says how sure the model is; the system picks the follow-up question that
would narrow the diagnosis most; and a "don't miss" list names serious diseases to rule out. Optionally, MedGemma (a
medical language model) reviews the result against StatPearls textbook chapters, and every sentence it writes is
checked against its source by a separate model before the doctor sees it.

## 2. Architecture

```
Doctor's form (symptoms in English or Roman Urdu, vitals, labs, age, sex)
   |  backend removes identifiers; sends symptoms, vitals, labs, age, sex, month, follow-up answers only
   v
1 Understanding     symptom matcher (88 symptoms)  -> if it finds < 2 symptoms: MedGemma 4B extraction (quotes checked)
2 Ensemble          XGBoost 0.8 + logistic regression 0.2 (+ knowledge model while questioning)  -> calibrated probabilities
3 Context + labs    age/sex priors (learned), season priors (knowledge), lab/vital likelihood factors
4 Uncertainty       90% conformal answer set (Mondrian by number of symptoms), model agreement
5 Next question     symptom with the highest expected information gain (max 5, stops below 0.05 bits)
6 Don't miss        serious diseases that fit the findings, with a rule-out question
7 Evidence review   (on request) StatPearls search -> MedGemma reviewer -> sceptic -> judge -> NLI sentence check
   v
Report on the doctor's page: probabilities, answer set, next question, don't miss, tests, red flags, guideline
```

Code: `ai-engine/diagnosis_v2/` (stages above: `pipeline.py`, `models/`, `context.py`, `conformal.py`,
`questioning.py`, `dont_miss.py`, `llm/`, `service.py`). API: `ai-engine/app.py` (`/v2/predict/diagnosis`,
`/v2/diagnosis/review`). The first model stays available (`diagnosis_engine/`) and is used automatically if
Diagnosis 2.0 is not loaded.

## 3. Diseases and data

**30 diseases** (`diagnosis_v2/data/diseases.py`): the first model's 19 (dengue, malaria, typhoid, tuberculosis,
pneumonia, viral hepatitis, UTI, gastroenteritis, common cold, chickenpox, asthma, GERD, peptic ulcer, migraine,
allergy, influenza, bronchitis, pharyngitis, sinusitis) plus anaemia, acute coronary syndrome (heart attack),
stable angina, COPD, otitis media, whooping cough, laryngitis, panic attack, anaphylaxis, fungal skin infection and
diabetes. Each has an urgency: emergency (heart attack, anaphylaxis), urgent, or routine.

**88 symptoms** (`diagnosis_v2/data/vocabulary.py`): the first model's vocabulary plus 26 new symptoms.

| Source | Licence | Used for | Notes |
|---|---|---|---|
| DDXPlus (Fansi Tchango et al., NeurIPS 2022) | CC BY 4.0 | 19 diseases, official train/validate/test splits | Synthetic patients; every evidence code mapped or ignored with a reason (`data/DDXPLUS_MAPPING.md`) |
| Symptom2Disease (Kaggle) | CC0 | Real patient-style sentences | Read by the same matcher the app uses; test sentences never read while writing patterns |
| Disease Symptom Prediction, "itachi" (Kaggle) | CC BY-SA 4.0 | Real symptom lists | Only ~5 distinct cases per disease after removing copies |
| Synthetic patients (`data/synthetic.py`) | ours | **Training only**, 2,000 per disease for the 11 Kaggle-only diseases | From symptom frequencies read from WHO, StatPearls, ADA, ICHD-3; approximate, not clinician-reviewed |

Splits: Table 1 (`core_report.json` → `data`): train 60,256, validation 5,838, test 18,754 (18,481 DDXPlus + 273 real).
Validation and test cases are always real or DDXPlus, never our synthetic patients.

## 4. Components, methods and results

### 4.1 Core model: XGBoost (Phase 2)
- **Method:** XGBoost on the 88 symptoms only (history, age and sex left out so the model cannot learn which dataset a
  case came from). Grid search on validation over depth, child weight and the weight of real cases; chosen depth 8,
  111 trees, real cases weighted x20. Temperature scaling (T = 1.33) fitted on validation, real and DDXPlus 50/50.
  Code: `models/core.py`, `models/train_core.py`; script `training/train_diagnosis_v2.py`.
- **Results (Table 2, `core_report.json` → `test`):** top-1 96.4% on all test cases, 96.7% on DDXPlus, **77.9% on
  real Symptom2Disease sentences** (top-3 93.3%), ECE 2.1%. Weakest diseases (Table 3): dengue 54.5%, typhoid 57.1%,
  chickenpox 72.2%, COPD 73.5%.
- **Versus the first model (Table 4, `core_report.json` → `versus_v1`):** on the shared test cases of v1's 19 diseases,
  v1 95.5% vs v2 96.6% (choosing among 30) or 97.3% (among 19); McNemar p < 0.001. On real Symptom2Disease sentences
  v1 is better (91.9% vs 75.8%), **but v1 was trained on those sentences and on part of the DDXPlus test split**, so the
  comparison favours v1 (stated in the file).

### 4.2 Ensemble (Phase 5)
- **Method:** three members, each temperature-calibrated: XGBoost, multinomial logistic regression (C = 0.3), and a
  naive-Bayes "knowledge model" built from the symptom-frequency table (uses absent findings). Weights chosen on
  validation: **XGBoost 0.8, logistic 0.2, knowledge 0** (`phase5_report.json` → `weights`). While the doctor answers
  follow-up questions the weights switch to XGBoost 0.48, logistic 0.12, knowledge 0.4 (chosen in simulation,
  `questioning.json`). Code: `models/ensemble.py`, `models/knowledge.py`, `models/train_ensemble.py`.
- **Results (Table 5):** the ensemble is **not significantly more accurate** than XGBoost alone (McNemar p = 0.61 all,
  0.63 real). Its value is **agreement as a confidence signal** (Table 6, Figure 3): when all three models put the
  same disease first (89% of all test cases) the top diagnosis is right 98.7% of the time, versus 78.0% when they
  disagree. On real cases only: agree 58.2% of the time, right 83.7% vs 74.6%.

### 4.3 TabPFN-3: a pretrained neural network for tables (Phase 5, offline; research mode)
- **What it is:** TabPFN-3 (Prior Labs) is a transformer pretrained on millions of synthetic tables. It does not
  train on our data: it reads training cases as context (here 20,000) and predicts in one pass. Run on a Modal L4 GPU.
  Code: `models/eval_tabpfn.py`, `models/train_tabpfn_ensemble.py`, `models/tabpfn_remote.py`, `cloud/tabpfn_modal.py`.
- **Accuracy (Table 10, `tabpfn_report.json`):** same top-1 as XGBoost (96.7% DDXPlus; 81.0% vs 79.1% real, McNemar
  p = 0.44), better log loss (real 0.612 vs 0.737) and calibration on DDXPlus. In the ensemble (weights TabPFN 0.6,
  XGBoost 0.2, logistic 0.2, chosen on validation) accuracy is unchanged (p = 1.0).
- **Answer sets (Table 12, `tabpfn_ensemble_report.json`):** with TabPFN in the ensemble and the conformal sets
  recalibrated the same way (real validation cases plus copies cut to 2 and 3 symptoms), the **90% answer sets are 15%
  smaller** on real test cases (3.91 → 3.31 diseases; with 3 symptoms 4.39 → 2.86), and more of them name a single
  disease (24.5% → 27.6%). Coverage stays near the target but is slightly lower (89.3% → 88.6%; 91.6% → 89.6% with 3
  symptoms), so the gain is not entirely free. **Research finding: better probabilities make the model surer without
  changing its ranking.**
- **Why it is not used live:** (1) speed: about 18 s per call even on a warm L4 GPU (measured 2026-12-06; TabPFN reads
  the 20,000 context cases on every prediction), so about 40 s per diagnosis against under 1 s now; (2) licence: the
  TabPFN-3 weights are non-commercial, research and evaluation only (TABPFN-3 License v1.0), not for end users or a
  hosted service; (3) it needs a paid GPU for every diagnosis.
- **Research mode (switch, off by default):** the code can put TabPFN in the live ensemble for a demo (badge on the
  page; automatic fallback to the standard ensemble if TabPFN does not answer in time; follow-up answers always use the
  standard ensemble). To switch on: `modal deploy cloud/tabpfn_modal.py`, engine `DIAGNOSIS_TABPFN=1
  DIAGNOSIS_TABPFN_TIMEOUT_S=60`, backend `DIAGNOSIS_TIMEOUT_MS=120000`. Off: start the engine without
  `DIAGNOSIS_TABPFN` and `modal app stop medpilot-tabpfn`.

### 4.4 Age, sex and season (Phase 3)
- **Method:** age-band and sex factors per disease learned from the training data, applied with strength 0.75 (chosen
  on validation); season factors for 11 diseases are **knowledge-based** (Pakistan surveillance patterns, e.g. dengue
  and malaria after the monsoon) and not validated, because no dataset records the month. Code: `context.py`.
- **Results (Table 7, `phase3_report.json` → `context`):** DDXPlus log loss 0.0943 → 0.0875 and ECE 2.5% → 2.4%; top-1
  unchanged (McNemar p = 0.66). It improves the probabilities, not the ranking.

### 4.5 90% answer sets: conformal prediction (Phase 3)
- **Method:** split conformal prediction (LAC score, 1 − probability of the true disease), **Mondrian by number of
  symptoms** (2 / 3 / 4+), because a 2-symptom case is much less certain than a 6-symptom one. Calibrated on 154 real
  validation cases plus copies cut to 2 and 3 symptoms (462 calibration cases). LAC was chosen over APS because APS
  sets were far larger. Code: `conformal.py`; settings `conformal.json`.
- **Results (Table 8, `phase3_report.json` → `conformal`):** on real test cases, coverage **89.3%** against the 90%
  target (86.7% with 2 symptoms, 91.6% with 3, 90.6% with 4+); mean set size 3.9 diseases, 1.3 with 4+ symptoms.
  Single-disease sets were right 91.0% of the time. APS for comparison: 98.0% coverage but 14.8 diseases per set.

### 4.6 Next question: information gain (Phase 4)
- **Method:** for every symptom not yet asked, the expected drop in entropy of the disease distribution if its answer
  were known, using the symptom table P(symptom | disease). The best one is shown as "Ask next"; the answer re-runs the
  model. Stops after 5 questions or when no question gains 0.05 bits. "No" answers are recorded but given strength 0,
  because validation showed they hurt (`phase4_report.json` → `grid`). Code: `questioning.py`.
- **Evaluation:** simulation. Each test case starts with 2 of its symptoms; the simulated patient answers truthfully
  from the case's full record. Compared with random questions and no questions.
- **Results (Table 9, Figure 1):** after 5 questions, top-1 **50.9% → 91.8% on DDXPlus** (random 64.2%) and
  **44.3% → 57.9% on real cases** (random 48.7%). The gain is smaller on real cases because their records hold few
  symptoms to answer from.

### 4.7 Don't miss (Phase 7)
- **Method:** a serious disease (emergency or urgent) that is not the top diagnosis is listed if the model gives it at
  least 2%, or if at least half of the patient's symptoms are typical of it (P(symptom | disease) ≥ 0.30). Each item
  names the fitting symptoms and one question to rule it in or out: the unasked symptom common in that disease and
  uncommon in the top diagnosis. At most 3 items, emergencies first. From our own symptom table, not a language model
  (the plan named the PrimeKG knowledge graph; our table is learned from our data and fully explainable).
  Code: `dont_miss.py`.
- **Evaluation:** behaviour checked in tests and on the sample cases; no separate accuracy figure was measured.

### 4.8 Language-model layer: MedGemma (Phases 6-7)
- **Models:** MedGemma 4B (L4 GPU) and MedGemma 27B text (A100-80GB, served with vLLM) from Google, run on Modal, a
  pay-per-second cloud GPU service. Only de-identified clinical text is sent. Code: `llm/`, `cloud/medgemma_modal.py`.
- **Extraction fallback** (`llm/extractor.py`): used only when the matcher finds fewer than 2 symptoms. Every symptom
  the model returns must come from our 88-symptom list and quote words that appear in the patient's text; one phrase
  maps to one symptom.
- **Evidence review** (`llm/evidence.py`, `llm/evidence_review.py`), on the doctor's request only:
  1. search the StatPearls library (our literature RAG, `rag/corrective.py`) for each likely disease, preferring the
     disease's own chapter;
  2. reviewer: MedGemma writes which findings fit or argue against each disease, with numbered citations;
  3. sceptic: a second pass lists what is wrong or missing;
  4. judge (27B only): merges both; the 4B "fast" mode merges by rules;
  5. **verification:** every sentence is checked against its cited passage by a natural-language-inference model
     (DeBERTa-v3-base-mnli-fever-anli, entailment ≥ 0.5). Only supported sentences are shown.
  A review is only run when it is useful: an uncertain result, a finding added by the language model, or an emergency
  disease at 2% or more. A confident, safe result is not reviewed.
- **Results (Table 11, `phase6_check_4b.json`, `phase6_check_27b.json`; 4 sample cases):**
  - **27B:** 16 of 18 sentences supported by their source, 0 contradicted; correct StatPearls chapters; extracted the
    vague Roman Urdu stomach case (peptic ulcer 95.1%) that 4B could not. Reviews took 28-31 s with the model running;
    the dengue review took 417 s because it included the cold start (the GPU starting up).
  - **4B:** extracted the chest-pain case correctly (heart attack 97.2%) but produced no usable cited sentences in the
    review; the safety checks dropped everything rather than show unsupported text.
  - **Decision:** 4B for extraction (cheap), 27B for reviews (quality). The statistics, not the language model, decide
    the diagnosis: in an early test 4B alone missed dengue on a textbook dengue case.

### 4.9 Integration (Phase 8)
- **Backend** (`backend/services/diagnosisModelService.js`, `clinicalDecisionSupportService.js`): calls `/v2` by
  default (`DIAGNOSIS_ENGINE_VERSION`), falls back to the first model if Diagnosis 2.0 is unavailable and says so on the
  page; checks and copies every field of the engine's answer; new route `POST /api/clinical-support/diagnosis/evidence-review`.
  Disease information (tests, red flags, follow-up, guideline) for all 30 diseases: `backend/data/diseaseKnowledge.js`.
- **Frontend** (`frontend/src/pages/doctor/clinicalSupport/components/`): "Narrowing it down" (`NarrowingSection.jsx`:
  model agreement, answer set, Ask next with Yes/No, don't miss) and "Evidence review" (`EvidenceReviewPanel.jsx`).
- **Privacy:** the engine receives symptoms, vitals, lab values, age, sex, month and follow-up answers; never name,
  CNIC, phone or date of birth (tested in `backend/tests/diagnosisV2.test.js`).

## 5. Limitations (state these in the report)

1. **Not clinically reviewed:** the disease information, synthetic symptom frequencies, season factors and lab
   factors are drafts from cited public sources, not checked by a clinician.
2. **Few real test cases:** 273 real cases in total, and some diseases have very few (gastroenteritis has 1). Real-case
   accuracy (77.9-79.8%) is the honest figure; DDXPlus figures (~96.7%) are on synthetic patients.
3. **Synthetic training for 11 diseases:** dengue, malaria, typhoid, hepatitis, UTI, gastroenteritis, chickenpox, peptic
   ulcer, migraine, fungal infection and diabetes are trained mostly on our synthetic patients; dengue (54.5%) and
   typhoid (57.1%) recall are low.
4. **The ensemble does not raise accuracy** significantly; its benefit is the agreement signal. The page's sentence
   "when all agree, right 98.7% of the time" is the all-test figure (mostly DDXPlus); on real cases it is 83.7%.
5. **Question evaluation is simulated**, not with real patients.
6. **Season factors are not validated** (no data has the month).
7. **MedGemma results come from 4 sample cases.** TabPFN is evaluated offline only (about 18 s per call live, and a
   non-commercial research licence); its smaller answer sets come with slightly lower coverage.
8. **Comparison with v1 is biased toward v1** (v1 saw some test cases in training).

## 6. Note on the current final report (docs/final-report)

`sections/ch4_algorithms.tex` describes a different design for this part: a neural partial-VAE model over 49 diseases,
an interview of up to 30 questions with severity-weighted information gain, and class-conditional conformal sets.
**That design was not built.** What was built is described above (30 diseases, calibrated XGBoost/logistic ensemble,
information gain over at most 5 questions, conformal sets grouped by number of symptoms). Its `\result{}`
placeholders should not be filled with these numbers as they stand: rewrite the section to match the system, or
discuss with the team first.

## 7. How to reproduce

From `ai-engine/` with its virtual environment (Python 3.13):

```
python training/build_diagnosis_v2_data.py --download   # DDXPlus + Kaggle -> data/processed/diagnosis_v2 (zips not in git)
python training/train_diagnosis_v2.py                    # Phase 2, ~5 min -> core_report.json
python training/train_diagnosis_v2_ensemble.py           # Phase 5, ~25 s  -> phase5_report.json, and re-fits Phases 3-4 on
                                                         #   the ensemble -> phase3_report.json, phase4_report.json
# fit_diagnosis_v2_phase3.py and eval_diagnosis_v2_questions.py fit Phases 3-4 on the core model alone (the order used
# while building); do not run them after the ensemble script, or the shipped ensemble results are replaced.
modal run cloud/tabpfn_modal.py                          # TabPFN comparison on a GPU (costs Modal credit)
modal run cloud/tabpfn_modal.py::calibrate               # TabPFN on the cut-down calibration cases (costs Modal credit)
python training/fit_diagnosis_v2_tabpfn.py               # TabPFN ensemble answer sets, CPU -> tabpfn_ensemble_report.json
modal run cloud/medgemma_phase6_check.py::check --size 27b   # MedGemma check (costs Modal credit)
python diagnosis_v2/docs/make_tables.py                  # rebuild tables and figures
```
