# TabPFN-3 in Diagnosis 2.0: implementation, results and impact

Material for the report. TabPFN-3 was added to Diagnosis 2.0 on 2026-12-05/06, first as an offline comparison and
then as an optional ensemble member ("research mode"). Every number below comes from
`ai-engine/models/diagnosis_v2/tabpfn_report.json` and `tabpfn_ensemble_report.json`; Tables 10 and 12 in
`tables/ALL_TABLES.md` (CSV: `tables/t10_tabpfn.csv`, `tables/t12_tabpfn_answer_sets.csv`) are generated from them.

## 1. Summary (one paragraph for the report)

TabPFN-3 is a pretrained transformer for tabular data. We tested it against our own models on the same test cases and
then added it to the Diagnosis 2.0 ensemble with recalibrated conformal answer sets. It was **as accurate as XGBoost**
(no significant difference) but gave **better-calibrated probabilities**, and with it the **90% answer sets became 15%
smaller** on real test cases (3.91 → 3.31 diseases) with coverage still close to the target (88.6% vs 89.3%). Because
it takes about 18 seconds per call on a cloud GPU and its licence allows research use only, it is kept as an offline
research result and an optional demo switch; the live system runs the faster XGBoost and logistic regression ensemble.

## 2. What TabPFN is

- **TabPFN** ("Prior-data Fitted Network", Prior Labs) is a neural network, a transformer, pretrained on millions of
  synthetic tables so that it has learned how to predict from tables in general.
- **No training on our data:** at prediction time it reads training cases as context together with the new patient
  and predicts in one forward pass (in-context learning). We gave it 19,987 of our training cases as context: every real
  case plus a balanced sample of the others per disease.
- **Version:** TabPFN-3 (handles up to 160 classes; we have 30 diseases), run on an NVIDIA L4 GPU on Modal.

Why we tried it: it is a state-of-the-art neural model for tables and a strong, fair test of whether our classic
models (XGBoost, logistic regression) leave accuracy on the table. It also brings a neural network into the design,
as the project's models document planned.

## 3. How it was implemented

### 3.1 Offline comparison
1. TabPFN predicted every validation (5,838) and test (18,754) case on a Modal L4 (`cloud/tabpfn_modal.py`).
   Fit (reading the context) took 7.3 s; predicting all cases took 55.0 s.
2. Same protocol as our other models (`models/eval_tabpfn.py`): a temperature fitted on validation (T = 1.27), the
   weights of a four-member ensemble chosen on validation (grid in steps of 0.1), everything measured once on test.
3. Chosen weights: **TabPFN 0.6, XGBoost 0.2, logistic regression 0.2** (knowledge model 0).

### 3.2 Answer sets for the ensemble with TabPFN
1. The conformal answer sets depend on the model, so they were recalibrated for the TabPFN ensemble with the same
   method as the standard one (LAC, one threshold each for 2, 3 and 4+ symptoms, 90% target).
2. Calibration cases: the real validation cases plus copies cut down to 2 and 3 symptoms, identical to the ones used for
   the standard ensemble. TabPFN predicted the 854 cut-down cases in one short GPU run (`tabpfn_modal.py::calibrate`).
3. Fitting the sets runs on a laptop CPU (`models/train_tabpfn_ensemble.py`, `training/fit_diagnosis_v2_tabpfn.py`).

### 3.3 Research mode (optional live switch)
- TabPFN runs as a service on Modal (class `TabPFNService`); the engine calls it as a fourth ensemble member
  (`models/tabpfn_remote.py`, `adapters/core.py`, `service.py`).
- Safeguards: a hard wait limit with automatic fallback to the standard ensemble; follow-up answers always use the
  standard ensemble (its question weights were validated without TabPFN); the page shows a "Research mode" badge.
- **Off by default.** Switch on for a demo: `modal deploy cloud/tabpfn_modal.py`, engine `DIAGNOSIS_TABPFN=1
  DIAGNOSIS_TABPFN_TIMEOUT_S=60`, backend `DIAGNOSIS_TIMEOUT_MS=120000`.
- Tests: `tests/test_diagnosis_v2_tabpfn.py` (joins the ensemble, falls back when unavailable, off by default; uses a
  fake TabPFN, no GPU).

## 4. Results

### 4.1 Accuracy and calibration (Table 10, `tabpfn_report.json`)

| Model | Test set | Top-1 | Log loss | ECE |
|---|---|---|---|---|
| XGBoost | DDXPlus (18,481) | 96.7% | 0.091 | 2.2% |
| TabPFN-3 | DDXPlus | 96.7% | 0.080 | 1.2% |
| XGBoost | Real (273) | 79.1% | 0.737 | 5.0% |
| TabPFN-3 | Real | 81.0% | 0.612 | 5.4% |
| Standard ensemble | Real | 79.8% | 0.696 | 4.5% |
| Ensemble + TabPFN | Real | 79.1% | 0.568 | 4.6% |

- TabPFN vs XGBoost, McNemar: p = 0.81 (all), 0.87 (DDXPlus), 0.44 (real). **No significant accuracy difference.**
  On real cases TabPFN was right where XGBoost was wrong 16 times, and the reverse 11 times.
- Ensemble with vs without TabPFN, McNemar: p = 1.0 (all and DDXPlus), 0.77 (real).
- **Log loss is clearly better** (real: 0.737 XGBoost → 0.612 TabPFN → 0.568 ensemble with TabPFN): the probabilities
  are closer to the truth even though the top diagnosis does not change.

### 4.2 Answer sets (Table 12, `tabpfn_ensemble_report.json`)

| Real test cases | n | Set size: standard | Set size: + TabPFN | Single-disease sets: standard | + TabPFN | Coverage: standard | + TabPFN |
|---|---|---|---|---|---|---|---|
| All | 819 | 3.91 | **3.31** | 24.5% | 27.6% | 89.3% | 88.6% |
| 2 symptoms | 352 | 4.74 | 4.67 | 8.2% | 6.0% | 86.7% | 86.7% |
| 3 symptoms | 297 | 4.39 | **2.86** | 14.1% | 24.2% | 91.6% | 89.6% |
| 4+ symptoms | 170 | 1.33 | 1.27 | 76.5% | 78.2% | 90.6% | 91.2% |

(819 = the 273 real test cases as given plus copies cut to 2 and 3 symptoms.) On the DDXPlus test cases the sets held
the true disease 99.8% of the time with 1.11 diseases on average.

### 4.3 Speed (measured 2026-12-06)

| | Standard ensemble | With TabPFN |
|---|---|---|
| Where it runs | laptop / server CPU | cloud GPU (Modal L4) |
| Time per diagnosis | under 1 s | about 40 s (two TabPFN calls of about 18 s each: the case, then the explanations) |
| First diagnosis after a pause | under 1 s | plus the GPU start-up |
| Cost per diagnosis | none | paid GPU time |

TabPFN takes about 18 s per call even on a running GPU and whatever the batch size, because it reads the ~20,000
context cases on every prediction. Its cache mode (`fit_mode="fit_with_cache"`) made no difference in our test.

## 5. Impact on the system

| Aspect | Impact |
|---|---|
| Which disease comes first | **None**: accuracy unchanged (not significant) |
| Quality of the percentages | **Better** calibrated probabilities (lower log loss) |
| How sure the model can say it is | **15% smaller answer sets**; most of the gain with 3 symptoms (4.39 → 2.86) |
| Coverage promise (90%) | Slightly lower (88.6% vs 89.3%): close to the target but not a free gain |
| Speed | About 40× slower per diagnosis (about 40 s vs under 1 s) |
| Cost and dependencies | Needs a paid cloud GPU and an internet connection for every diagnosis |
| Licence | TabPFN-3 weights: non-commercial, research and evaluation only |

**Decision:** keep TabPFN as an offline research result and an optional demo switch; the live system uses the
standard ensemble.

## 6. Licence (state this in the report)

TabPFN-3 weights are under the "TABPFN-3 License v1.0" (Prior Labs, non-commercial). It allows "testing, evaluation, or
research not tied to commercial gain, production deployment, or revenue generation", including "academic research".
It does not allow use "in direct or indirect interactions with end users or production systems", or offering the
model as a hosted service, without a commercial licence. Our use (offline evaluation and research demos run by the
project team) is within these terms; a deployed clinical product would need a commercial licence.
Source: https://huggingface.co/Prior-Labs/tabpfn_3/blob/main/LICENSE and https://docs.priorlabs.ai/models

## 7. Points for the discussion chapter

1. **A neural foundation model did not beat XGBoost in accuracy** on our data, which supports choosing a calibrated
   tree ensemble for the live system. This agrees with the wider finding that tree models remain strong on tabular data.
2. **Better calibration translated into smaller answer sets.** Conformal sets reward good probabilities: the same
   coverage target was met with fewer diseases per set, a practical benefit for the doctor.
3. **Engineering limits matter:** a model that is equally accurate but about 40× slower and research-licensed is not
   the right choice for a consultation tool, but it is a valid research comparison.
4. **Future work:** a smaller context (faster, needs re-evaluation), a commercial licence, or distilling TabPFN's
   probabilities into a fast local model.

## 8. Files

| File | What it is |
|---|---|
| `cloud/tabpfn_modal.py` | Modal: offline comparison, calibration run, `TabPFNService` for research mode |
| `diagnosis_v2/models/eval_tabpfn.py` | Offline evaluation (temperature, weights, McNemar) → `tabpfn_report.json` |
| `diagnosis_v2/models/train_tabpfn_ensemble.py` | Answer sets for the ensemble with TabPFN → `tabpfn_ensemble_report.json` |
| `diagnosis_v2/models/tabpfn_remote.py` | Live client with wait limit and fallback (research mode) |
| `training/fit_diagnosis_v2_tabpfn.py` | Runs the answer-set fitting |
| `models/diagnosis_v2/tabpfn_report.json`, `tabpfn_ensemble_report.json` | The results |
| `tests/test_diagnosis_v2_tabpfn.py` | Tests (fake TabPFN) |
