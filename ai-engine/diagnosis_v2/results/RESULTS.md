# Diagnosis 2.0 - measured results

Every number below was printed by the project's own scripts in a single run on 2026-12-05 (commands and timings in `RUNLOG.md`,
raw script output in `logs/`, JSON reports copied alongside). Nothing was tuned or re-run to improve a number.
Data: 60,256 train / 5,838 validate / 18,754 test cases, 88 symptoms, 30 diseases.

## 1. Core model (XGBoost) - `train_diagnosis_v2.py`

Chosen on validation: max_depth 8, min_child_weight 1, real_weight 20, 111 trees, temperature 1.333.
(This table is the XGBoost core alone; it was trained before the ensemble.)

| Test group | n | top-1 | top-3 | balanced acc. | ECE |
|---|---:|---:|---:|---:|---:|
| all | 18754 | 0.964 | 0.999 | 0.927 | 0.022 |
| ddxplus (synthetic patients from the DDXPlus release) | 18481 | 0.967 | 1.000 | 0.967 | 0.022 |
| real_text_s2d (Kaggle symptom-to-disease sentences) | 253 | 0.787 | 0.913 | 0.803 | 0.063 |
| itachi (small real-profile set) | 20 | 0.950 | 1.000 | 0.941 | 0.054 |
| kaggle_only_diseases (diseases with no DDXPlus data) | 177 | 0.831 | 0.966 | 0.861 | 0.040 |

Caveats: the "real" groups are small (n=273 total; itachi n=20). 11 of the 30 diseases have only 1-22 test cases (gastroenteritis: 1;
diabetes: 11; viral hepatitis: 13), so per-disease numbers for them mean very little. Those eleven diseases have no DDXPlus data and their
training rows are mostly synthetic (2,000 each); `data_summary.json` records the similarity of the synthetic rows to the real ones.

### Abstention
The script picks a confidence threshold on real validation cases so that answered cases reach 80% accuracy. It chose **threshold 0.0, i.e. the
model never abstains**: it answers 100% of real test cases and 79.85% of them are right (validation: 82.47%). So in this run abstention
brings no measured benefit; the model does not decline low-confidence cases at this setting.

### Versus the v1 model (19 diseases), 10,215 test cases
| | top-1 |
|---|---:|
| v1 | 0.9552 |
| v2 scored over all 30 diseases | 0.9664 |
| v2 restricted to v1's 19 diseases | 0.9732 |

McNemar, v2 (of 30) vs v1: v2 right/v1 wrong 301, v2 wrong/v1 right 186, p = 0.0 (the script prints 0.0, i.e. below its 6-decimal precision);
significant at 0.05. By source (v1 / v2-of-30): ddx n=9974: 0.9559 / 0.9709; itachi n=18: 1.0 / 0.9444; **s2d n=223: 0.9193 / 0.7668** (v2 is worse on the Kaggle-sentence cases).
Code caution, from the report: v1 was trained on 400 patients per disease from the DDXPlus test split and on all Kaggle rows, so some of these test cases were in
v1's training data; the comparison favours v1 (including the s2d drop for v2).
The JSON also holds a McNemar for v2 restricted to 19 diseases vs v1: 302 / 118.

## 2. Ensemble vs core - `train_diagnosis_v2_ensemble.py`

Weights chosen on validation: xgboost 0.8, knowledge 0.0, logistic 0.2 (logistic C=0.3). Test (all 18,754 / ddxplus 18,481 / real 273):

| model | group | top-1 | top-3 | balanced | log-loss | ECE |
|---|---|---:|---:|---:|---:|---:|
| xgboost | all | 0.964 | 0.999 | 0.927 | 0.101 | 0.022 |
| xgboost | real | 0.798 | 0.919 | 0.834 | 0.742 | 0.059 |
| knowledge | all | 0.898 | 0.988 | 0.823 | 0.398 | 0.146 |
| knowledge | real | 0.524 | 0.740 | 0.530 | 1.947 | 0.124 |
| logistic | all | 0.963 | 0.999 | 0.931 | 0.119 | 0.036 |
| logistic | real | 0.802 | 0.941 | 0.835 | 0.719 | 0.055 |
| **ensemble** | all | 0.964 | 0.999 | 0.932 | 0.103 | 0.025 |
| **ensemble** | ddxplus | 0.967 | 1.000 | 0.967 | 0.095 | 0.026 |
| **ensemble** | real | 0.802 | 0.923 | 0.837 | 0.698 | 0.033 |

Ensemble vs XGBoost alone (McNemar): all 11 vs 9 discordant, p = 0.824; ddxplus 7 vs 6, p = 1.0; real 4 vs 3, p = 1.0. **None significant: the ensemble
is not measurably more accurate than XGBoost alone.** Its measurable differences are lower real-case log-loss (0.698 vs 0.742) and ECE (0.033 vs 0.059),
on only 273 cases. The knowledge model got weight 0 in the final ensemble (it is used later while questioning, see section 4).
Agreement: when all models agree (89.0% of all cases, 57.9% of real cases) accuracy is 0.987 (real: 0.842); when they disagree 0.779 (real: 0.748).

## 3. Phase 3: context priors and conformal answer sets - `fit_diagnosis_v2_phase3.py`
(fitted on the ensemble's predictions, since the ensemble existed)

Age/sex/season priors, strength 0.75, on 18,481 DDXPlus test cases: top-1 0.9667 -> 0.9669, log-loss 0.0947 -> 0.0878, ECE 0.0256 -> 0.0240;
McNemar 24 vs 20, p = 0.652 (not significant; calibration improves slightly, accuracy does not measurably change).

Conformal answer sets, target 90% coverage, calibrated on 154 real validation cases plus copies cut to 2 and 3 symptoms. The script chose **LAC**.
Real test (n = 819, which is the 273 real cases at full length plus copies cut to 2 and 3 symptoms), per-bucket quantiles:

| bucket (symptoms) | n | coverage | mean set size | single-disease share (accuracy when single) |
|---|---:|---:|---:|---|
| all | 819 | 0.888 | 3.97 | 24.8% (0.9015) |
| 2 | 352 | 0.864 | 4.81 | 8.2% (0.7586) |
| 3 | 297 | 0.906 | 4.48 | 14.8% (0.9545) |
| 4+ | 170 | 0.906 | 1.33 | 76.5% (0.9154) |

Coverage is just under the 90% target overall (0.888) and for 2-symptom inputs (0.864); calibration data is small.
With one global quantile instead of per-bucket: coverage 0.883, mean size 3.64. APS (not chosen): coverage 0.981, mean size 14.76 (too large to be useful among 30 diseases).

## 4. Phase 4: accuracy vs number of questions (simulated) - `eval_diagnosis_v2_questions.py`
Start from 2 symptoms, up to 5 questions; chosen on validation: knowledge weight while questioning 0.4, absent-findings strength 0.0.
Cells are top-1 / mean answer-set size / set coverage.

Real test cases (n = 273):

| policy | q=0 | q=1 | q=2 | q=3 | q=4 | q=5 |
|---|---|---|---|---|---|---|
| information gain | 0.451/5.06/0.84 | 0.505/6.86/0.92 | 0.553/6.61/0.90 | 0.560/5.98/0.89 | 0.571/5.56/0.90 | 0.579/5.61/0.89 |
| random | 0.451/5.06/0.84 | 0.472/6.70/0.90 | 0.483/6.71/0.91 | 0.483/6.71/0.91 | 0.483/6.73/0.91 | 0.491/6.72/0.90 |
| none | 0.451/5.06/0.84 | same at every q | same | same | same | 0.451/5.06/0.84 |

DDXPlus test cases (n = 1500):

| policy | q=0 | q=1 | q=2 | q=3 | q=4 | q=5 |
|---|---|---|---|---|---|---|
| information gain | 0.509/4.94/0.86 | 0.648/5.30/0.99 | 0.785/3.81/0.99 | 0.861/2.60/0.99 | 0.899/2.15/0.99 | 0.920/1.88/0.99 |
| random | 0.509/4.94/0.86 | 0.597/6.20/0.99 | 0.605/6.07/0.99 | 0.615/6.02/0.99 | 0.626/5.94/0.99 | 0.635/5.84/0.99 |
| none | 0.509/4.94/0.86 | same at every q | same | same | same | 0.509/4.94/0.86 |

Reading: information-gain questioning beats random and no questions on both groups. On real cases it lifts top-1 only from 0.451 to 0.579 after 5 questions,
and the answer set does not shrink (5.06 -> 5.61); on DDXPlus it reaches 0.920 with sets of 1.88. Real-case accuracy from 2 starting symptoms (0.451) is far below the full-input accuracy (0.802).

## 5. Tests - `pytest tests/test_diagnosis_v2_*.py`
**111 passed, 1 failed** (112 collected). The failure is `test_diagnosis_v2_pipeline.py::test_modal_medgemma_reports_unavailable_instead_of_crashing`: it needs the `modal` package, which is not installed here (a cloud-only test; not fixed).

## 6. Limits stated in (or implied by) the code, and what was not run
- Questioning is **simulated**: the patient answers yes/no from the stored record. A Kaggle sentence that does not mention a symptom does not prove it is absent, so some "no" answers are assumptions; real patients answer less reliably than a record (`eval_phase4.py` docstring).
- The v1 comparison favours v1 (training overlap, quoted above).
- Real-case groups are small (273 test cases; 11 diseases have <=22 test cases), so confidence intervals would be wide; none were computed.
- Eleven diseases are trained mainly on 2,000 synthetic rows each, not real patients.
- NOT run (need Modal / MedGemma / TabPFN / Hugging Face / API keys, per instructions): `ai-engine/cloud/`, `diagnosis_v2/llm/`, `diagnosis_v2/models/eval_tabpfn.py`. No MedGemma evidence-review or TabPFN numbers exist from this run.
