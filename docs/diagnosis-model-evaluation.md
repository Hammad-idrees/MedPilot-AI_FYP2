# Statistical diagnosis model: implementation and evaluation

Model version `2026-11-17-e2e113a6`, trained 2026-11-17. Generated from `ai-engine/models/diagnosis_card.json` by `python training/diagnosis_report.py`; every number below comes from that file.

## 1. What the model does

Given the symptoms a doctor types (free text, English or Roman Urdu), the patient's vital signs and the results of the lab reports the doctor selects, the model returns a calibrated probability for each of the 19 diseases it covers, chosen as common in Pakistan:

Dengue fever, Malaria, Typhoid (enteric fever), Pulmonary tuberculosis, Pneumonia, Acute viral hepatitis, Urinary tract infection, Acute gastroenteritis, Common cold / viral upper respiratory infection, Chickenpox (varicella), Bronchial asthma, Gastro-oesophageal reflux disease (GERD), Peptic ulcer disease, Migraine, Allergic rhinitis / allergy, Influenza, Acute bronchitis, Viral pharyngitis (sore throat), Acute sinusitis.

It runs locally inside the `ai-engine` service. No external API is involved. The pipeline:

1. **Symptom matcher**: free text to 62 symptoms, with negation ("no cough", "khansi nahi") and spelling correction.
2. **Statistical model**: Gradient boosting (XGBoost) (max_depth 4, n_estimators 200), temperature scaling, trained on symptoms.
3. **Dataset-shift tempering** of the displayed probabilities (temperature 1.5, section 4.5).
4. **Bayes update** with likelihood ratios for lab results and vital signs (platelets, WBC, ALT, SpO2 and others).
5. **Abstention**: below 40.0% for the top disease the case is reported as uncertain.

## 2. Data

| Dataset | Used for | Rows | Cases used | Notes |
|---|---|---|---|---|
| Kaggle *Disease Symptom Prediction* (itachi9604) | training | 1920 rows for these diseases | 116 | 1804 exact duplicates removed |
| Kaggle *Symptom2Disease* (niyarrbarman) | training and evaluation | 650 sentences | 581 | 29 duplicate sentences removed, 40 with fewer than 2 recognised symptoms dropped |

Hepatitis A and the *Jaundice* class of both datasets form **acute viral hepatitis**. Hepatitis E is left out (its profile is fulminant liver failure). Tuberculosis and gastroenteritis exist only in the itachi data.

**Symptom matcher coverage.** The patterns were written from the first 20 sentences of each disease. On those sentences 94.9% yield at least 2 symptoms; on the 367 sentences never read while writing them, 92.6% do (mean 4.62 symptoms per sentence).

## 3. Method

- **Augmentation.** Each training case is turned into simulated doctor entries: 2 to 8 of its symptoms, often with one or two symptoms typical of *other* diseases (real presentations overlap; the public datasets almost never do), occasionally an unrelated one. Every disease gets the same number. Augmentation happens after the train/test split, on training rows only.
- **Candidates (nine).** Seven single models: Bernoulli Naive Bayes, multinomial logistic regression, random forest, gradient boosting (XGBoost), a support vector machine (RBF kernel), k-nearest neighbours (Jaccard distance on the symptom sets) and a neural network (one hidden layer); and two ensembles: soft voting of Naive Bayes and logistic regression, and stacking (Naive Bayes, logistic regression, XGBoost, k-NN and the neural network combined by a logistic-regression meta-model trained on their out-of-fold probabilities).
- **Tuning.** Grid search inside the inner cross-validation (Naive Bayes smoothing, logistic regression C, forest depth and leaf size, boosting depth, SVM C, number of neighbours, network regularisation); the ensembles use the tuned single models.
- **Calibration.** None, temperature scaling, sigmoid (Platt) and isotonic, cross-fitted: the calibrator learns only from out-of-fold predictions, on typical and on hard entries (2 to 4 symptoms, up to two of other diseases).
- **Selection.** The family, its settings and the calibration method with the lowest inner log loss, measured on held-out cases as written, reduced to 3 symptoms, and reduced to 3 symptoms plus one or two of other diseases. The rule was fixed before the final training.
- **Evaluation.** Nested cross-validation (5 outer, 3 inner folds) over the Symptom2Disease cases, with the itachi profiles always in training. The inner loop chooses the model family, its settings and the calibration method by log loss on its held-out cases: as written, reduced to 3 symptoms, and reduced to 3 symptoms plus one typical of another disease (real presentations overlap); each outer fold is scored once. Augmentation (which adds such overlapping symptoms) happens after the split, on training rows only.

## 4. Results

### 4.1 Headline (nested cross-validation, Symptom2Disease sentences as written)

| Top-1 accuracy | Top-3 accuracy | Macro F1 | Log loss | Brier | ECE |
|---|---|---|---|---|---|
| 88.6% | 98.5% | 0.892 | 0.377 | 0.174 | 0.034 |

These numbers estimate the whole procedure (choose a model, then train it). In the outer folds the procedure chose: Gradient boosting (XGBoost), Gradient boosting (XGBoost), Gradient boosting (XGBoost), Gradient boosting (XGBoost), Gradient boosting (XGBoost). Run once on all the data, it chose **Gradient boosting (XGBoost)**, the model the application uses (its own outer-fold scores are in section 4.2).

These sentences yield 4.62 symptoms on average and are fairly templated, so this is the optimistic end. Section 4.3 gives the realistic numbers for doctors who type only a few symptoms.

Recall per disease: dengue 72.0%, malaria 100.0%, typhoid 82.0%, pneumonia 97.9%, viral_hepatitis 100.0%, uti 88.1%, common_cold 87.8%, chickenpox 90.5%, asthma 98.0%, gerd 85.7%, peptic_ulcer 82.0%, migraine 100.0%, allergy 71.7%.

Confusion matrix (rows: true disease, columns: predicted):

| | dengue | malaria | typhoid | pneumonia | viral_hepatitis | uti | gastroenteritis | common_cold | chickenpox | asthma | gerd | peptic_ulcer | migraine | allergy | influenza | bronchitis | pharyngitis |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **dengue** | 36 | 3 | 0 | 0 | 0 | 1 | 0 | 0 | 9 | 0 | 0 | 1 | 0 | 0 | 0 | 0 | 0 |
| **malaria** | 0 | 44 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| **typhoid** | 1 | 0 | 41 | 0 | 1 | 2 | 1 | 0 | 0 | 0 | 0 | 4 | 0 | 0 | 0 | 0 | 0 |
| **pneumonia** | 0 | 0 | 0 | 46 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 |
| **viral_hepatitis** | 0 | 0 | 0 | 0 | 38 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| **uti** | 1 | 0 | 2 | 0 | 1 | 37 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 0 | 0 | 0 | 0 |
| **common_cold** | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 43 | 0 | 1 | 0 | 0 | 0 | 1 | 1 | 3 | 0 |
| **chickenpox** | 4 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 38 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| **asthma** | 0 | 0 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 48 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| **gerd** | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 0 | 0 | 0 | 36 | 5 | 0 | 0 | 0 | 0 | 0 |
| **peptic_ulcer** | 0 | 0 | 4 | 0 | 0 | 3 | 0 | 0 | 0 | 0 | 0 | 32 | 0 | 0 | 0 | 0 | 0 |
| **migraine** | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 43 | 0 | 0 | 0 | 0 |
| **allergy** | 2 | 0 | 1 | 0 | 0 | 0 | 0 | 1 | 4 | 2 | 0 | 0 | 1 | 33 | 1 | 0 | 1 |

### 4.2 Model comparison and McNemar test

Nine candidates, each tuned in the inner loop (grid search) and calibrated, scored on the same outer folds. Training time is per fit on the development machine; prediction time is per case.

| Model | Top-1 | Top-3 | Macro F1 | Log loss | Brier | ECE | Training (s) | Prediction (ms/case) |
|---|---|---|---|---|---|---|---|---|
| Gradient boosting (XGBoost) **(best log loss)** | 88.6% | 98.5% | 0.892 | 0.377 | 0.174 | 0.034 | 47.72 | 0.163 |
| SVM (RBF kernel) | 88.6% | 98.3% | 0.892 | 0.406 | 0.188 | 0.043 | 93.94 | 1.143 |
| Stacking ensemble | 88.5% | 97.9% | 0.893 | 0.430 | 0.189 | 0.052 | 292.18 | 1.925 |
| Random forest | 85.2% | 98.1% | 0.857 | 0.452 | 0.218 | 0.046 | 25.51 | 0.547 |
| Logistic regression | 85.0% | 95.7% | 0.856 | 0.484 | 0.220 | 0.047 | 9.35 | 0.01 |
| Ensemble (NB + LR) | 83.8% | 95.3% | 0.846 | 0.516 | 0.234 | 0.050 | 7.46 | 0.021 |
| Neural network (MLP) | 83.7% | 95.2% | 0.846 | 0.522 | 0.238 | 0.039 | 14.82 | 0.01 |
| Naive Bayes | 80.5% | 94.2% | 0.813 | 0.599 | 0.262 | 0.032 | 6.5 | 0.021 |
| k-nearest neighbours | 78.3% | 96.2% | 0.788 | 0.614 | 0.297 | 0.063 | 36.1 | 2.136 |

Exact McNemar test, Gradient boosting (XGBoost) (the best log loss) against each other model (paired right/wrong outcomes on the same cases):

| Gradient boosting (XGBoost) vs | Best right, other wrong | Best wrong, other right | p-value | Significant (0.05) |
|---|---|---|---|---|
| Naive Bayes | 61 | 14 | 0.000 | yes |
| Logistic regression | 31 | 10 | 0.001 | yes |
| Random forest | 30 | 10 | 0.002 | yes |
| SVM (RBF kernel) | 11 | 11 | 1.000 | no |
| k-nearest neighbours | 71 | 11 | 0.000 | yes |
| Neural network (MLP) | 40 | 11 | 0.000 | yes |
| Ensemble (NB + LR) | 40 | 12 | 0.000 | yes |
| Stacking ensemble | 6 | 5 | 1.000 | no |

**Reading.** Gradient boosting (XGBoost) is significantly more accurate (or less) than: Naive Bayes, Logistic regression, Random forest, k-nearest neighbours, Neural network (MLP), Ensemble (NB + LR); the other differences are within chance. The models differ more in the quality of their probabilities (log loss, Brier score), which is what a confidence score depends on and what the selection rule uses. Accuracy is limited mainly by the data, not by the algorithm.

### 4.3 Robustness: accuracy by number of symptoms entered

The held-out sentences reduced to k of their symptoms (random draws), and the same with one symptom typical of another disease added (an overlapping presentation, the realistic case), scored with the model selected in each fold (before tempering):

| Symptoms entered | Top-1 | Top-3 | ECE | Top-1, +1 overlapping | Top-3, +1 overlapping | ECE, +1 overlapping |
|---|---|---|---|---|---|---|
| 2 | 64.9% | 88.9% | 0.036 | 53.0% | 82.9% | 0.088 |
| 3 | 77.5% | 95.9% | 0.050 | 69.4% | 91.6% | 0.036 |
| 4 | 83.7% | 97.6% | 0.025 | 77.1% | 95.4% | 0.024 |
| 6 | 88.1% | 98.5% | 0.029 | 82.5% | 96.4% | 0.022 |

![Accuracy by number of symptoms](diagnosis-model/symptom-count.svg)

### 4.4 Calibration

The selected model with each calibration method (settings fixed at the selected ones; outer folds), on the sentences as written and on realistic entries (3 symptoms plus one of another disease):

| Calibration | Log loss | Brier | ECE | Top-1 | Log loss (realistic) | ECE (realistic) |
|---|---|---|---|---|---|---|
| None | 0.369 | 0.173 | 0.041 | 88.6% | 0.930 | 0.039 |
| Temperature scaling (selected) | 0.379 | 0.176 | 0.038 | 88.6% | 0.932 | 0.037 |
| Sigmoid (Platt) | 0.405 | 0.179 | 0.023 | 88.3% | 1.021 | 0.034 |
| Isotonic | 0.401 | 0.181 | 0.029 | 87.9% | 1.024 | 0.045 |

![Reliability diagram](diagnosis-model/reliability.svg)

Points on the dashed line mean that a stated probability is right that often. The chart uses realistic entries because with full sentences almost every prediction is above 90%, leaving the middle of the range nearly empty; bins with fewer than 10 predictions are not drawn.
Isotonic calibration has the lowest ECE here but a clearly worse log loss: with a small calibration set it produces some near-zero probabilities for the true disease. This is why the selection rule uses log loss, not ECE.

### 4.5 Dataset-shift tempering (a stated assumption)

Calibrated to these datasets, the model gives a classic presentation (for example cough, blood in sputum, weight loss and night sweats) about 99% for one disease. On the data that is accurate: each disease is an almost fixed symptom list, and even with overlapping symptoms added such cases are almost always right. It is not realistic for patients, whose symptoms overlap far more (night sweats and weight loss also come with HIV, lymphoma or pneumonia), and the data cannot show this.

The probabilities the application shows are therefore tempered: p^(1/T), renormalised, with **T = 1.5**. Tempering keeps each case's ranking, so top-1 and top-3 accuracy are unchanged; it only states them less strongly. For comparison, the temperature that best calibrates the hardest simulated entries (2 symptoms plus 2 of other diseases, n = 581) is **1.355**. T = 1.5 is deliberately more cautious than the data alone supports, as a margin for real-world overlap; it is a clinical assumption to be revisited with local patient data.

| Realistic entries (3 symptoms + 1 overlapping) | Top-1 accuracy | Mean top probability | ECE | Log loss |
|---|---|---|---|---|
| Calibrated to the data (before tempering) | 69.4% | 70.4% | 0.036 | 0.934 |
| As displayed (T = 1.5) | 69.4% | 54.2% | 0.152 | 1.047 |

On the simulated data the displayed probabilities are therefore cautious (lower than the observed accuracy); the trade-off is chosen on purpose, because overconfidence is the more dangerous error in clinical decision support.

### 4.6 Abstention

On realistic entries, with the displayed probabilities, answering only when the top disease reaches at least 40.0% gives 80.1% accuracy on 69.3% of cases (target: 80.0% accuracy, fixed before training). Below the threshold the page reports the case as uncertain and points to the tests that would decide it.

![Abstention curve](diagnosis-model/abstention.svg)

### 4.7 Cross-dataset tests

Trained on one dataset, tested on the other, with default settings (nothing tuned on the test dataset):

| Direction | Model | Top-1 (as written) | Top-3 (as written) | Top-1 (3 symptoms) |
|---|---|---|---|---|
| itachi → Symptom2Disease | Naive Bayes | 76.1% | 89.7% | 66.6% |
| itachi → Symptom2Disease | Logistic regression | 73.0% | 87.4% | 62.6% |
| itachi → Symptom2Disease | Random forest | 70.7% | 88.3% | 61.5% |
| itachi → Symptom2Disease | Gradient boosting (XGBoost) | 71.3% | 86.1% | 64.2% |
| itachi → Symptom2Disease | SVM (RBF kernel) | 70.9% | 85.7% | 60.2% |
| itachi → Symptom2Disease | k-nearest neighbours | 70.7% | 86.9% | 61.5% |
| itachi → Symptom2Disease | Neural network (MLP) | 72.8% | 88.5% | 64.5% |
| itachi → Symptom2Disease | Ensemble (NB + LR) | 74.7% | 87.8% | 66.6% |
| itachi → Symptom2Disease | Stacking ensemble | 73.2% | 83.7% | 61.1% |
| Symptom2Disease → itachi | Naive Bayes | 85.3% | 99.0% | 65.7% |
| Symptom2Disease → itachi | Logistic regression | 85.3% | 97.1% | 77.5% |
| Symptom2Disease → itachi | Random forest | 93.1% | 98.0% | 63.7% |
| Symptom2Disease → itachi | Gradient boosting (XGBoost) | 85.3% | 97.1% | 69.6% |
| Symptom2Disease → itachi | SVM (RBF kernel) | 83.3% | 99.0% | 68.6% |
| Symptom2Disease → itachi | k-nearest neighbours | 79.4% | 94.1% | 60.8% |
| Symptom2Disease → itachi | Neural network (MLP) | 88.2% | 99.0% | 72.5% |
| Symptom2Disease → itachi | Ensemble (NB + LR) | 85.3% | 99.0% | 71.6% |
| Symptom2Disease → itachi | Stacking ensemble | 86.3% | 93.1% | 67.7% |

### 4.8 Tuberculosis and gastroenteritis (profile recovery, optimistic)

These two diseases are only in the itachi data, so no independent test exists. The itachi profiles reduced to 3 symptoms, scored by models that were trained on those same profiles: top-1 76.9%, top-3 95.8%. Per disease: dengue 76.0%, malaria 80.0%, typhoid 80.0%, tuberculosis 91.7%, pneumonia 46.2%, viral_hepatitis 73.3%, uti 100.0%, gastroenteritis 100.0%, common_cold 39.2%, chickenpox 97.5%, asthma 100.0%, gerd 98.6%, peptic_ulcer 100.0%, migraine 100.0%, allergy 73.7%, influenza 62.5%, bronchitis 81.7%, pharyngitis 84.3%, sinusitis 96.0%. This only shows that the model can recognise the textbook profile from a few of its symptoms; it is not a measure of accuracy on real patients.

## 5. Lab results and vital signs

Bayes update with likelihood ratios. Each factor is P(finding | disease) / P(finding | the other diseases). The symptom model's probability for a disease is multiplied by the factor and the nine probabilities are renormalised. Within a group of related tests only the strongest factor per disease counts (they are not independent); the combined factor per disease is kept between 1/20 and 20.

**Status:** Dengue factors for platelets and WBC are LEARNED from 1,000 real febrile patients (evidence_learned.json). All other factors are APPROXIMATE and pending clinical review: the direction of each effect follows the cited sources; the numbers are conservative estimates, not values taken from a single study.

Lab rules: PLT, WBC, NEUT, HCT, ALT, AST, BILT, CRP, ESR. Vital-sign rules: SPO2, RR, SBP, relative bradycardia. Temperature and pulse enter as symptoms (fever, fast heart rate), because the model was trained on them.

Worked examples produced by the saved model (probability after the update, with the symptom-only probability in brackets):

| Case | 1st | 2nd | 3rd |
|---|---|---|---|
| Fever with aches, no labs | malaria 56.2% (56.2%) | dengue 13.5% (13.5%) | influenza 10.0% (10.0%) |
| Same symptoms, low platelets and low WBC | dengue 60.8% (13.5%) | malaria 31.7% (56.2%) | influenza 2.2% (10.0%) |
| Fever, vomiting, poor appetite, abdominal pain, no labs | typhoid 31.1% (31.1%) | peptic_ulcer 20.8% (20.8%) | viral_hepatitis 11.7% (11.7%) |
| Same symptoms, ALT 950 and bilirubin 4.2 | viral_hepatitis 71.2% (11.7%) | typhoid 9.5% (31.1%) | peptic_ulcer 6.3% (20.8%) |
| Fever and cough, no labs | bronchitis 38.9% (38.9%) | tuberculosis 16.2% (16.2%) | pneumonia 9.7% (9.7%) |
| Fever and cough, low SpO2, fast breathing, high WBC and CRP | pneumonia 67.4% (9.7%) | bronchitis 13.6% (38.9%) | tuberculosis 8.5% (16.2%) |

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
- Covers 19 diseases only; any other diagnosis is outside its scope.
- DDXPlus patients are synthetic (generated from a medical knowledge base) and its symptom questions were mapped to this model's symptoms by hand; influenza, bronchitis, viral pharyngitis and acute sinusitis come only from DDXPlus.
- The displayed probabilities are softened with a dataset-shift temperature of 1.5 (a clinical assumption, not learned): the datasets lack the symptom overlap of real patients, so the data-calibrated model claims near-certainty for classic presentations. Ranking and accuracy are unchanged; on the clean test data the shown probabilities are therefore deliberately cautious.
- Some symptom links are artefacts of the data (for example, Symptom2Disease's urinary infection sentences often mention fever and headache, so fever with headache alone can rank urinary infection high); such vague entries are reported as uncertain.

## 7. Reproducing

```
cd ai-engine
python training/train_diagnosis.py      # trains, evaluates, writes models/diagnosis.joblib and models/diagnosis_card.json
python training/diagnosis_report.py     # writes this report and the charts
python -m pytest -q                      # includes the matcher, evidence and model tests
```

Training and evaluation took 3327.0 s on the development machine.
