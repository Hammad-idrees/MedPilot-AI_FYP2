# Statistical diagnosis model: implementation and evaluation

Model version `2026-11-13-3fc4eabd`, trained 2026-11-13. Generated from `ai-engine/models/diagnosis_card.json` by `python training/diagnosis_report.py`; every number below comes from that file.

## 1. What the model does

Given the symptoms a doctor types (free text, English or Roman Urdu), the patient's vital signs and the results of the lab reports the doctor selects, the model returns a calibrated probability for each of nine diseases common in Pakistan:

Dengue fever, Malaria, Typhoid (enteric fever), Pulmonary tuberculosis, Pneumonia, Acute viral hepatitis, Urinary tract infection, Acute gastroenteritis, Common cold / viral upper respiratory infection.

It runs locally inside the `ai-engine` service. No external API is involved. The pipeline:

1. **Symptom matcher**: free text to 49 symptoms, with negation ("no cough", "khansi nahi") and spelling correction.
2. **Statistical model**: Soft-voting ensemble of Bernoulli Naive Bayes (alpha 1.0) and multinomial logistic regression (C 1.0), sigmoid (Platt) calibration, trained on symptoms.
3. **Dataset-shift tempering** of the displayed probabilities (temperature 2.0, section 4.5).
4. **Bayes update** with likelihood ratios for lab results and vital signs (platelets, WBC, ALT, SpO2 and others).
5. **Abstention**: below 40.0% for the top disease the case is reported as uncertain.

## 2. Data

| Dataset | Used for | Rows | Cases used | Notes |
|---|---|---|---|---|
| Kaggle *Disease Symptom Prediction* (itachi9604) | training | 1200 rows for these diseases | 80 | 1120 exact duplicates removed |
| Kaggle *Symptom2Disease* (niyarrbarman) | training and evaluation | 350 sentences | 320 | 22 duplicate sentences removed, 8 with fewer than 2 recognised symptoms dropped |

Hepatitis A and the *Jaundice* class of both datasets form **acute viral hepatitis**. Hepatitis E is left out (its profile is fulminant liver failure). Tuberculosis and gastroenteritis exist only in the itachi data.

**Symptom matcher coverage.** The patterns were written from the first 20 sentences of each disease. On those sentences 99.3% yield at least 2 symptoms; on the 192 sentences never read while writing them, 96.4% do (mean 5.56 symptoms per sentence).

## 3. Method

- **Augmentation.** Each training case is turned into simulated doctor entries: 2 to 8 of its symptoms, often with one or two symptoms typical of *other* diseases (real presentations overlap; the public datasets almost never do), occasionally an unrelated one. Every disease gets the same number. Augmentation happens after the train/test split, on training rows only.
- **Candidates.** Bernoulli Naive Bayes, multinomial logistic regression, random forest, and a soft-voting ensemble of Naive Bayes and logistic regression.
- **Tuning.** Grid search inside the inner cross-validation (Naive Bayes smoothing, logistic regression C, forest depth and leaf size).
- **Calibration.** None, temperature scaling, sigmoid (Platt) and isotonic, cross-fitted: the calibrator learns only from out-of-fold predictions, on typical and on hard entries (2 to 4 symptoms, up to two of other diseases).
- **Selection.** The family, its settings and the calibration method with the lowest inner log loss, measured on held-out cases as written, reduced to 3 symptoms, and reduced to 3 symptoms plus one or two of other diseases. The rule was fixed before the final training.
- **Evaluation.** Nested cross-validation (5 outer, 3 inner folds) over the Symptom2Disease cases, with the itachi profiles always in training. The inner loop chooses the model family, its settings and the calibration method by log loss on its held-out cases: as written, reduced to 3 symptoms, and reduced to 3 symptoms plus one typical of another disease (real presentations overlap); each outer fold is scored once. Augmentation (which adds such overlapping symptoms) happens after the split, on training rows only.

## 4. Results

### 4.1 Headline (nested cross-validation, Symptom2Disease sentences as written)

| Top-1 accuracy | Top-3 accuracy | Macro F1 | Log loss | Brier | ECE |
|---|---|---|---|---|---|
| 96.2% | 99.7% | 0.963 | 0.140 | 0.064 | 0.038 |

These numbers estimate the whole procedure (choose a model, then train it). In the outer folds the procedure chose: Ensemble (NB + LR), Ensemble (NB + LR), Ensemble (NB + LR), Ensemble (NB + LR), Ensemble (NB + LR). Run once on all the data, it chose **Ensemble (NB + LR)**, the model the application uses (its own outer-fold scores are in section 4.2).

These sentences yield 5.56 symptoms on average and are fairly templated, so this is the optimistic end. Section 4.3 gives the realistic numbers for doctors who type only a few symptoms.

Recall per disease: dengue 90.0%, malaria 100.0%, typhoid 96.0%, pneumonia 100.0%, viral_hepatitis 100.0%, uti 88.1%, common_cold 100.0%.

Confusion matrix (rows: true disease, columns: predicted):

| | dengue | malaria | typhoid | pneumonia | viral_hepatitis | uti | common_cold |
|---|---|---|---|---|---|---|---|
| **dengue** | 45 | 3 | 2 | 0 | 0 | 0 | 0 |
| **malaria** | 0 | 44 | 0 | 0 | 0 | 0 | 0 |
| **typhoid** | 1 | 0 | 48 | 0 | 1 | 0 | 0 |
| **pneumonia** | 0 | 0 | 0 | 47 | 0 | 0 | 0 |
| **viral_hepatitis** | 0 | 0 | 0 | 0 | 38 | 0 | 0 |
| **uti** | 0 | 0 | 4 | 0 | 1 | 37 | 0 |
| **common_cold** | 0 | 0 | 0 | 0 | 0 | 0 | 49 |

### 4.2 Model comparison and McNemar test

Each family tuned in the inner loop and scored on the same outer folds:

| Model | Top-1 | Top-3 | Macro F1 | Log loss | Brier | ECE |
|---|---|---|---|---|---|---|
| Naive Bayes | 95.0% | 99.4% | 0.950 | 0.164 | 0.075 | 0.042 |
| Logistic regression | 96.2% | 99.1% | 0.962 | 0.136 | 0.062 | 0.043 |
| Random forest | 94.7% | 99.4% | 0.947 | 0.191 | 0.080 | 0.031 |
| Ensemble (NB + LR) | 96.2% | 99.7% | 0.963 | 0.140 | 0.064 | 0.038 |

Exact McNemar test, ensemble against each model (paired right/wrong outcomes on the same cases):

| Ensemble vs | Ensemble right, other wrong | Ensemble wrong, other right | p-value | Significant (0.05) |
|---|---|---|---|---|
| Naive Bayes | 4 | 0 | 0.125 | no |
| Logistic regression | 2 | 2 | 1.000 | no |
| Random forest | 8 | 3 | 0.227 | no |

**Reading.** McNemar finds no significant difference in top-1 accuracy between the ensemble and any single model. The models differ more in the quality of their probabilities (log loss, Brier score), which is what a confidence score depends on and what the selection rule uses.

### 4.3 Robustness: accuracy by number of symptoms entered

The held-out sentences reduced to k of their symptoms (random draws), and the same with one symptom typical of another disease added (an overlapping presentation, the realistic case), scored with the model selected in each fold (before tempering):

| Symptoms entered | Top-1 | Top-3 | ECE | Top-1, +1 overlapping | Top-3, +1 overlapping | ECE, +1 overlapping |
|---|---|---|---|---|---|---|
| 2 | 78.2% | 96.3% | 0.112 | 60.5% | 92.6% | 0.080 |
| 3 | 89.9% | 99.4% | 0.086 | 81.3% | 97.8% | 0.038 |
| 4 | 94.1% | 99.4% | 0.057 | 88.2% | 98.9% | 0.039 |
| 6 | 96.2% | 99.7% | 0.042 | 92.9% | 98.9% | 0.033 |

![Accuracy by number of symptoms](diagnosis-model/symptom-count.svg)

### 4.4 Calibration

The selected model with each calibration method (settings fixed at the selected ones; outer folds), on the sentences as written and on realistic entries (3 symptoms plus one of another disease):

| Calibration | Log loss | Brier | ECE | Top-1 | Log loss (realistic) | ECE (realistic) |
|---|---|---|---|---|---|---|
| None | 0.139 | 0.063 | 0.037 | 96.2% | 0.554 | 0.044 |
| Temperature scaling | 0.142 | 0.064 | 0.040 | 96.2% | 0.557 | 0.047 |
| Sigmoid (Platt) (selected) | 0.141 | 0.064 | 0.040 | 96.2% | 0.518 | 0.043 |
| Isotonic | 0.147 | 0.068 | 0.040 | 96.6% | 0.611 | 0.045 |

![Reliability diagram](diagnosis-model/reliability.svg)

Points on the dashed line mean that a stated probability is right that often. The chart uses realistic entries because with full sentences almost every prediction is above 90%, leaving the middle of the range nearly empty; bins with fewer than 10 predictions are not drawn.

### 4.5 Dataset-shift tempering (a stated assumption)

Calibrated to these datasets, the model gives a classic presentation (for example cough, blood in sputum, weight loss and night sweats) about 99% for one disease. On the data that is accurate: each disease is an almost fixed symptom list, and even with overlapping symptoms added such cases are almost always right. It is not realistic for patients, whose symptoms overlap far more (night sweats and weight loss also come with HIV, lymphoma or pneumonia), and the data cannot show this.

The probabilities the application shows are therefore tempered: p^(1/T), renormalised, with **T = 2.0**. Tempering keeps each case's ranking, so top-1 and top-3 accuracy are unchanged; it only states them less strongly. For comparison, the temperature that best calibrates the hardest simulated entries (2 symptoms plus 2 of other diseases, n = 320) is **1.45**. T = 2.0 is deliberately more cautious than the data alone supports, as a margin for real-world overlap; it is a clinical assumption to be revisited with local patient data.

| Realistic entries (3 symptoms + 1 overlapping) | Top-1 accuracy | Mean top probability | ECE | Log loss |
|---|---|---|---|---|
| Calibrated to the data (before tempering) | 81.3% | 77.5% | 0.038 | 0.535 |
| As displayed (T = 2.0) | 81.3% | 54.7% | 0.266 | 0.785 |

On the simulated data the displayed probabilities are therefore cautious (lower than the observed accuracy); the trade-off is chosen on purpose, because overconfidence is the more dangerous error in clinical decision support.

### 4.6 Abstention

On realistic entries, with the displayed probabilities, answering only when the top disease reaches at least 40.0% gives 90.6% accuracy on 73.6% of cases (target: 90.0% accuracy, fixed before training). Below the threshold the page reports the case as uncertain and points to the tests that would decide it.

![Abstention curve](diagnosis-model/abstention.svg)

### 4.7 Cross-dataset tests

Trained on one dataset, tested on the other, with default settings (nothing tuned on the test dataset):

| Direction | Model | Top-1 (as written) | Top-3 (as written) | Top-1 (3 symptoms) |
|---|---|---|---|---|
| itachi → Symptom2Disease | Naive Bayes | 87.2% | 97.2% | 81.6% |
| itachi → Symptom2Disease | Logistic regression | 85.6% | 95.6% | 78.4% |
| itachi → Symptom2Disease | Random forest | 86.6% | 95.6% | 75.9% |
| itachi → Symptom2Disease | Ensemble (NB + LR) | 86.2% | 96.2% | 78.1% |
| Symptom2Disease → itachi | Naive Bayes | 86.4% | 98.5% | 68.2% |
| Symptom2Disease → itachi | Logistic regression | 86.4% | 100.0% | 80.3% |
| Symptom2Disease → itachi | Random forest | 90.9% | 100.0% | 71.2% |
| Symptom2Disease → itachi | Ensemble (NB + LR) | 86.4% | 98.5% | 78.8% |

### 4.8 Tuberculosis and gastroenteritis (profile recovery, optimistic)

These two diseases are only in the itachi data, so no independent test exists. The itachi profiles reduced to 3 symptoms, scored by models that were trained on those same profiles: top-1 84.2%, top-3 98.8%. Per disease: dengue 76.0%, malaria 90.0%, typhoid 82.9%, tuberculosis 82.2%, pneumonia 93.3%, viral_hepatitis 70.0%, uti 100.0%, gastroenteritis 100.0%, common_cold 93.3%. This only shows that the model can recognise the textbook profile from a few of its symptoms; it is not a measure of accuracy on real patients.

## 5. Lab results and vital signs

Bayes update with likelihood ratios. Each factor is P(finding | disease) / P(finding | the other diseases). The symptom model's probability for a disease is multiplied by the factor and the nine probabilities are renormalised. Within a group of related tests only the strongest factor per disease counts (they are not independent); the combined factor per disease is kept between 1/20 and 20.

**Status:** Dengue factors for platelets and WBC are LEARNED from 1,000 real febrile patients (evidence_learned.json). All other factors are APPROXIMATE and pending clinical review: the direction of each effect follows the cited sources; the numbers are conservative estimates, not values taken from a single study.

Lab rules: PLT, WBC, NEUT, HCT, ALT, AST, BILT, CRP, ESR. Vital-sign rules: SPO2, RR, SBP, relative bradycardia. Temperature and pulse enter as symptoms (fever, fast heart rate), because the model was trained on them.

Worked examples produced by the saved model (probability after the update, with the symptom-only probability in brackets):

| Case | 1st | 2nd | 3rd |
|---|---|---|---|
| Fever with aches, no labs | malaria 56.8% (56.8%) | dengue 23.8% (23.8%) | common_cold 7.4% (7.4%) |
| Same symptoms, low platelets and low WBC | dengue 74.6% (23.8%) | malaria 22.2% (56.8%) | common_cold 1.1% (7.4%) |
| Fever, vomiting, poor appetite, abdominal pain, no labs | typhoid 40.4% (40.4%) | viral_hepatitis 27.3% (27.3%) | dengue 18.0% (18.0%) |
| Same symptoms, ALT 950 and bilirubin 4.2 | viral_hepatitis 86.9% (27.3%) | typhoid 6.4% (40.4%) | dengue 4.3% (18.0%) |
| Fever and cough, no labs | pneumonia 37.1% (37.1%) | common_cold 25.5% (25.5%) | tuberculosis 19.3% (19.3%) |
| Fever and cough, low SpO2, fast breathing, high WBC and CRP | pneumonia 92.8% (37.1%) | tuberculosis 3.6% (19.3%) | uti 1.9% (6.8%) |

Neither dataset contains lab results, so the lab update cannot be validated statistically here; the examples show that it moves the probabilities in the clinically expected direction. Every selected lab result is reported back to the doctor as used (with its effect) or not used (with the reason).

### 5.1 Lab values learned from real patients

Four further public datasets were checked before use. Only one passed for its lab values: **Dengue-Dataset-Bangladesh.csv** (1000 febrile patients from Dhaka tested for dengue: 533 dengue, 467 other fever; CC BY 4.0).

| Dataset | Verdict |
|---|---|
| Dengue-Dataset-Bangladesh.csv (Dhaka) | accepted: lab values rounded as on real reports; platelets separate dengue with AUC 0.91, with realistic overlap (platelets <100k: LR+ about 7) |
| Dengue_clinical_dataset.csv (Munshiganj) | rejected: platelets and WBC separate dengue almost perfectly (AUC 0.99), no non-dengue patient has platelets below 100k, and values are unrounded (e.g. 149134): probably generated, or labelled from the labs |
| Dengue Fever Hematological Dataset.csv (Jamalpur) | rejected: platelets barely differ between groups (AUC 0.53), unrounded values and duplicate rows: probably artificially enlarged |
| data.csv (Burkina Faso) | not used for training: 90% malaria and many patients with two diagnoses at once |

NS1, IgG and IgM were dropped: the outcome was decided with them (NS1 agrees with it in 99% of patients). The dengue factors for platelets and WBC used by the application are now these learned likelihood ratios (each kept between 0.1 and 10), replacing the estimates:

| Test | Value (x10^3/uL) | Dengue / other fever | Learned likelihood ratio | 95% interval (bootstrap) |
|---|---|---|---|---|
| PLT | below 100 | 360 / 43 | 7.26 | 5.57-9.97 |
| PLT | 100-149 | 129 / 95 | 1.19 | 0.95-1.51 |
| PLT | 150 or more | 44 / 329 | 0.12 | 0.09-0.15 |
| WBC | below 4.0 | 275 / 47 | 5.08 | 3.88-6.99 |
| WBC | 4.0-11.0 | 258 / 396 | 0.57 | 0.52-0.63 |
| WBC | above 11.0 | 0 / 24 | 0.02 | 0.01-0.03 |

**Dengue versus other fever from platelets and WBC alone** (5-fold cross-validation, repeated 5 times): AUC Logistic regression 0.921, Random forest 0.936, Gradient boosting (XGBoost) 0.937; at a 50% cut-off about 88.6% sensitivity and 85.4% specificity. This is in line with published studies of routine blood counts in dengue.

The same dataset's symptom columns alone give AUC 0.994, which is not clinically plausible (symptoms alone usually reach about 0.7): they look generated or recorded after the diagnosis was known, so only the lab values of this dataset are used.

## 6. Limitations

- Training cases are public datasets, not patient records: itachi lists one symptom profile per disease, and the Symptom2Disease sentences appear to be written to order. Neither comes from Pakistani patients.
- Tuberculosis and gastroenteritis exist only in the itachi data; their accuracy is measured only by the optimistic profile-recovery test.
- The model has no age, sex, travel, season or duration-of-illness inputs.
- Some itachi profiles are clinically odd (common cold always with chest pain and high fever, tuberculosis always with yellow eyes).
- The lab and vital-sign likelihood ratios are approximate and await clinical review; the lab update cannot be validated with these datasets because neither contains lab results.
- Covers nine diseases only; any other diagnosis is outside its scope.
- The displayed probabilities are softened with a dataset-shift temperature of 2.0 (a clinical assumption, not learned): the datasets lack the symptom overlap of real patients, so the data-calibrated model claims near-certainty for classic presentations. Ranking and accuracy are unchanged; on the clean test data the shown probabilities are therefore deliberately cautious.
- Some symptom links are artefacts of the data (for example, Symptom2Disease's urinary infection sentences often mention fever and headache, so fever with headache alone can rank urinary infection high); such vague entries are reported as uncertain.

## 7. Reproducing

```
cd ai-engine
python training/train_diagnosis.py      # trains, evaluates, writes models/diagnosis.joblib and models/diagnosis_card.json
python training/diagnosis_report.py     # writes this report and the charts
python -m pytest -q                      # includes the matcher, evidence and model tests
```

Training and evaluation took 272.8 s on the development machine.
