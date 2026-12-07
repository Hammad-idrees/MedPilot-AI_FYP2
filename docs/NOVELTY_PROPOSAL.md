# MedPilot AI: Proposed Technical Contributions

**Custom diagnostic and risk models with guaranteed uncertainty for clinical decision support**

Proposal for supervisor review (revision 2). Status: proposed, not yet implemented. All data is public and all tooling is free.

---

## 1. Summary

MedPilot AI already has a working predictive-analytics module and a trained diagnosis model, both built from standard tabular models. Our own validation shows the remaining weakness is **trust**: probabilities do not carry over to new populations, and the models cannot say when they should not be believed.

This revision answers the supervisor's request for custom models by proposing **two purpose-built models** and an **evaluation layer** that tests them where it matters (calibration, safety, shift), not only accuracy.

| # | Component | One line |
|---|---|---|
| **M1** | Custom diagnostic model: severity-aware partial-observation neural network (set encoder, latent model, deep ensemble) | One neural model that diagnoses from whatever has been asked so far, predicts the answers not yet given, weights dangerous diseases more heavily and quantifies its own uncertainty. Trained on DDXPlus. |
| **M2** | Custom risk model: knowledge-structured multi-head monotone neural model | One model for diabetes, cardiovascular and kidney burden with clinician-sign constraints, leakage control and survey weighting. |
| **E1** | Conformal diagnosis sets with per-disease coverage | The system returns a set of diseases that contains the true one at a stated rate, including for dangerous rare diseases. |
| **E2** | Conformal-guarded adaptive interview | Chooses the next most informative question and stops under a rule that keeps the coverage guarantee. Compared with a neural question-chooser (V-IP style). |
| **E3** | Transport audit | Tests whether uncertainty guarantees survive moving to another population or time period, and reports failures. |

Each is framed as a rigorous, reproducible study built on established methods. None claims a new theorem. Close prior work exists for several parts (Section 5), so the contribution is the combination, the safety-oriented evaluation and the honest reporting of failures.

---

## 2. Where the system stands today

Facts from our own documents (`docs/PREDICTIVE_UPGRADE_PLAN.md`, `ai-engine/models/diagnosis_card.json`):

- **Predictive analytics.** Published scores (IDRS, KFRE, Pooled Cohort Equations) that can only raise a risk category, Theil-Sen trajectories, ADA/KDIGO care-gap rules, calibrated models with a 60-model bootstrap interval, SHAP drivers, NHANES cross-check models (22,807 adults) and a survey-design bootstrap.
- **Diagnosis.** A local XGBoost model over 19 diseases and 62 symptoms (nested cross-validation, n = 581): top-1 0.886, top-3 0.985, macro-F1 0.893, expected calibration error 0.034.

Measured limitations:

1. The Pima-trained diabetes model reaches AUROC 0.87 on NHANES with miscalibrated probabilities. The heart model does worse than an age-and-sex baseline there. The kidney model's 0.99 internal AUC does not transport.
2. The bootstrap interval captures model variance only and has **no coverage guarantee**.
3. The diagnosis model has no age, sex, travel, season or duration inputs, its data is partly synthetic, and none is Pakistani.
4. There is no local validation set.

Calibration is widely described as the weak point of clinical prediction models [1].

---

## 3. What "custom" means here, and design corrections

**Custom does not mean more accurate.** On small and medium tabular data, tree models remain state-of-the-art in a 45-dataset benchmark [38], so a custom network should not be expected to beat XGBoost on accuracy. Accuracy is also close to saturated on our benchmark: several methods exceed 97% F1 on DDXPlus [20, 21]. The custom models therefore have to earn their place on other axes: **explainability, clinical constraints, calibration, safety coverage, questions needed, and robustness under shift.** Every claim is judged against XGBoost and logistic baselines on those axes.

Two corrections were found while specifying the models, so the design below differs from what we first discussed:

1. **M1 is a neural model, not a Bayesian network.** A causal or Bayesian network was considered first. Counterfactual diagnosis [22] gains over associative ranking when a patient can have several diseases, but DDXPlus records have a single ground-truth pathology per patient (visible in its record structure). With one active disease a noisy-OR model reduces to naive Bayes over symptoms, so it would be neither custom nor advanced. The Bayesian network is kept only as an interpretable baseline and as a reference for checking the neural model's information gain.
2. **Anchoring M2 to a published score does not fit our NHANES data.** Published scores predict *incident* events (KFRE predicts kidney failure; PCE predicts ASCVD events). Our NHANES extract holds *prevalent* disease labels (diabetes diagnosis, coronary disease, angina, heart attack) and has no smoking, blood-pressure-treatment or waist variables that PCE and IDRS require. A residual correction on a published score is therefore deferred: it would need incident-outcome data (the optional mortality link in Section 8) and the missing inputs. M2 uses clinical knowledge through constraints and staging instead.

---

## 4. Background in one page

**Conformal prediction** wraps any trained model and, using a held-out calibration set, returns a *prediction set*. For an error rate α the set contains the true outcome with probability at least 1 − α, **provided calibration and future patients are exchangeable** (same population) [2].

- For classification the output is a set of labels. For a yes/no outcome it is one of {no}, {yes}, {both}, {empty}.
- The basic guarantee is **marginal**. **Class-conditional (Mondrian) conformal** calibrates each class separately, giving a per-class guarantee at the cost of larger sets when a class has little calibration data [3, 4, 10, 11].
- **Weighted conformal** extends the guarantee to *covariate shift* using an estimated likelihood ratio between target and source populations [5]. Label shift and outcome-definition shift need other tools [6, 7].

---

## 5. Related work and positioning

Verification level is stated in Section 11.

| Area | Existing work | What remains for us |
|---|---|---|
| Bayesian and causal diagnosis (baseline only) | Richens et al. [22]: counterfactual algorithm 77.26% vs 72.52% associative vs 71.40% for doctors on 1,671 vignettes; learning noisy-OR networks [23, 24] | Their setting is multimorbidity, which DDXPlus does not have. We use a Bayesian network as an interpretable baseline, not as the contribution. |
| **Partial-observation neural models with information gain** | **EDDI [42]** (partial VAE plus information-gain acquisition in latent space, reported on benchmarks and two health-care applications); VAEAC [43] (conditioning on any subset of features) | Close prior art for the architecture idea. Our differences: the 49-disease DDXPlus label set, a severity-aware loss, a deep ensemble with class-conditional conformal sets, and a stopping rule that keeps the guarantee. We found no paper combining these in one search, which is not proof none exists. |
| Neural question selection | Variational Information Pursuit [25] (reported 10–100x faster than classic IP and shorter chains than RL on vision and language tasks); active feature acquisition with generative surrogates [26] | Strong neural comparisons for E2, not tested by them on a medical disease label set in what we saw. |
| Greedy information gain in diagnosis | Guan and Baral [27]; ProbMedTOD [28] | Baselines. Greedy gain is reported to trail Bayesian-network-guided methods. |
| Generative diagnosis models | DDxT [20]; transformer multi-label [21] | Accuracy is near ceiling. We do not compete on accuracy. |
| **Conformal question selection** | **Conformal Information Pursuit [17]** (LLM probabilities; marginal coverage; four-option exam questions; no class-conditional handling) | Our gap: classical probabilistic model, real disease label set, per-disease coverage, and a stopping rule that keeps the guarantee. |
| Interpretable shape-function models | Neural additive models [29]; GA2M [30]; monotone lattices [31]; monotone constraints in a 2026 bladder-cancer study [32] | We adapt them to multi-condition risk with leakage control and survey weights. |
| Multi-task cardiometabolic risk | **CardioMeta [35]** (shared encoder, gated heads, calibration; NHANES with MIMIC-IV shift test; leakage control); a Research Square preprint [9] | Close prior art for the shared-encoder idea. Our differences: a kidney head tied to KDIGO and CKM staging [36], monotone sign constraints, NHANES survey-design handling, conformal guarantees and subgroup coverage. |
| Conformal for diabetes screening | Matabuena et al. [8]; preprint [9] | "Conformal diabetes" is not new. We do not claim it. |
| Conformal survival | Candès et al. [12]; [13]; [14] | Already covered. We propose no new survival method. |
| Model updating | Janssen et al. [33]: updating improved calibration in new patients | Baseline for transport: intercept and slope recalibration. |

C-IP is the closest threat to E2. It must be cited and compared against.

---

## 6. M1: severity-aware partial-observation neural diagnostic model

**Question.** Can one neural model diagnose from whatever has been asked so far, predict the answers not yet given, weight dangerous diseases more heavily, and report calibrated, guaranteed uncertainty?

**Data.** DDXPlus [18]: 134,529 patients, 49 pathologies, 223 evidence entries, with age, sex, initial complaint and a reference differential. Its conditions file carries a **severity level from 1 to 5** (5, 12, 17, 12 and 3 conditions per level; level 1 includes anaphylaxis, NSTEMI/STEMI and Ebola, so 1 appears to be the most severe; confirm the scale against the dataset paper).

**Architecture** (small networks in PyTorch; CPU is enough, and a free Colab GPU is optional):

1. **Question-answer tokens.** Each observed answer is a token built from a question embedding and an answer embedding. Questions that share a parent (for example the follow-up questions after "do you feel pain") share parameters.
2. **Permutation-invariant set encoder.** An attention-based encoder over the observed tokens plus age and sex produces a latent vector z, as in a partial VAE [42, 43]. The order of questions does not matter, and any subset of answers is a valid input. (The attention-based set encoder is our design choice; we have not found it verified in a medical setting.)
3. **Two outputs.** A disease head gives P(disease | answers so far). A decoder gives P(answer | answers so far) for every unasked question. The second output is what information gain needs, and it is computed in latent space as in EDDI [42].
4. **Training by random masking.** Evidence is randomly hidden during training so the model works at every stage of an interview. Loss: cross-entropy for the disease, reconstruction and KL terms for the latent model, and a **severity-weighted cost term** built from the DDXPlus severity levels that penalises missing a dangerous disease more than missing a mild one.
5. **Uncertainty.** A deep ensemble of several networks gives epistemic uncertainty, followed by temperature calibration, then E1 conformal sets. The ensemble disagreement can also feed the stopping rule in E2.

**Role of the Bayesian network.** A naive Bayes and a tree-augmented network are fitted as **baselines**. Because they give exact information gain, they also serve as a reference to check whether the neural model ranks questions sensibly.

**Comparison models.** Logistic regression, XGBoost, the Bayesian baselines, a V-IP-style querier-and-classifier pair [25], a DDxT-style transformer [20], and optionally TabPFN [39].

**Ablations.** Without the severity term, without masking, without the ensemble, and without the latent decoder (using a separate question model).

**Metrics.** Top-1 and top-k, calibration (ECE, log loss, Brier), agreement with the DDXPlus reference differential, recall for severity 1 and 2 diseases (the must-not-miss measure), robustness to missing or wrong answers, and the E1 and E2 measures below. As noted in Section 3, accuracy alone will not separate the models.

---

## 7. M2: knowledge-structured multi-head monotone risk model

**Question.** Can a single constrained model give calibrated, explainable risk across the diabetes, cardiovascular and kidney conditions that cluster together clinically, and stay reliable across time and subgroups?

**Setting.** Cardiovascular-kidney-metabolic (CKM) syndrome is the AHA's framework for the overlap of these conditions, with staged risk [36]; PREVENT is the newer AHA score that includes kidney and metabolic measures [37].

**Data.** NHANES 2011–2018 adults (22,807), already local. Inputs: age, sex, Asian flag, BMI, blood pressure, cholesterol, HDL, HbA1c, glucose, creatinine, urea, sodium, potassium, hemoglobin, albumin-creatinine ratio. Targets are **prevalent** conditions: diabetes (diagnosis or laboratory criteria), cardiovascular disease (coronary disease, angina or heart attack), and chronic kidney disease (eGFR or ACR criteria). The task is therefore **screening for undiagnosed or prevalent disease**, a clinic use case.

**Design.**
1. **Leakage control.** Each head excludes the variables that define its own target (for example the diabetes head excludes HbA1c and glucose; the kidney head excludes creatinine-derived eGFR and ACR). This follows the leakage concern raised by CardioMeta [35]. Our existing NHANES cross-check models must be audited for this.
2. **Per-feature shape functions** (neural additive style [29]) with **monotonic sign constraints** only where clinically defensible (for example risk does not fall with age or blood pressure). Constraints are enforced by construction, not hoped for [31, 32]. Non-monotone features such as BMI at low values are left free.
3. **Shared low-dimensional encoder** across heads to capture joint CKM burden, with head-specific additive terms.
4. **Survey weighting.** Loss uses NHANES examination weights, and intervals use the existing Rao-Wu design bootstrap.
5. **Calibration and conformal sets** on top (E1 method applied to risk heads, E3 for shift).

**Baselines.** Logistic regression, XGBoost, our existing NHANES cross-check models, a CardioMeta-style multi-task network without constraints, and optionally TabPFN.

**Evaluation.** Temporal validation (train 2011–2014, test 2015–2018), Asian-subgroup performance, calibration slope and intercept, survey-weighted AUROC with design-based intervals, subgroup conformal coverage, zero monotonicity violations by construction, and the leakage ablation. **Expected result, stated up front:** discrimination similar to XGBoost. The value claimed is explainability, guaranteed clinical shape constraints and calibrated, subgroup-checked uncertainty.

**Deferred.** A residual correction on a published score (see Section 3) needs incident-outcome data and missing inputs.

---

## 8. Evaluation layer

### E1: conformal diagnosis sets

1. Calibrate on a held-out split that is **never augmented**. Our deployed trainer augments cases, which breaks exchangeability.
2. Compare scores: LAC, APS [3] and RAPS [4]. Class-conditional calibration per disease [2], plus Clustered CP [10] and long-tailed variants [11] for rare classes.
3. Datasets: DDXPlus (train, calibration, test) for M1, and the deployed 19-disease model on its own held-out data, stated as non-Pakistani and partly synthetic.
4. Metrics: overall and per-disease coverage with intervals (about 30 calibration cases per class in the deployed data makes achieved coverage vary [2]), set size, singleton rate, recovery of the DDXPlus reference differential.

### E2: conformal-guarded adaptive interview

- **Selection.** For history h and question q with answers a: EIG(q) = H(D | h) − Σ_a P(a | h) · H(D | h, a), using M1's latent-space estimate of how each unasked answer would change the diagnosis [42], checked against exact information gain from a Bayesian-network reference.
- **Policies compared.** Random; static order; greedy EIG; two-step lookahead; C-IP-style minimum set size [17]; V-IP-style neural querier [25]; severity-weighted EIG.
- **Stopping design (our derivation, to be tested by simulation).** Stopping when the conformal set is small makes the stop depend on the conformal threshold and can break the guarantee. Instead: fix a stopping rule that does not use the threshold (for example top posterior at least τ, or a 30-question cap), run every calibration patient through the identical policy, and calibrate on the final-state scores. Patients stay exchangeable, so the marginal guarantee covers the whole ask-and-certify pipeline. This needs an empirical coverage check.
- **Simulation.** Start from the initial complaint, age and sex. Answer from the patient's recorded evidence, treating unlisted evidence as absent. Cap at 30 questions as in published setups.
- **Metrics.** Accuracy and coverage against questions asked, questions to a target set size, per-disease coverage for must-not-miss diseases. AARLC and BASD are DDXPlus baselines [18]; the only figures found are self-reported by [20], so they are cross-checks.
- **Product link.** M1 is trained on DDXPlus and is a research artifact. The deployed engine (19 diseases, 62 symptoms) has about 116 distinct profiles in its main source, too few to estimate answer likelihoods, so we do not claim the interview runs inside it. E1 applies to the deployed model directly.

### E3: transport audit

- **Existing models.** Pima-trained diabetes model to NHANES (and its Asian subgroup). **M2.** Temporal shift (2011–2014 to 2015–2018) and subgroup shift.
- **Compare** the 60-model bootstrap interval (measured for actual coverage), split conformal, weighted conformal [5], label-shift and bounded-shift variants [6, 7], intercept-and-slope recalibration [33], and local calibration as an upper bound.
- **Known obstacles, reported not hidden.** Pima is a female cohort, so we restrict to the overlap region. Pima and NHANES define diabetes differently, so under-coverage is an expected result and is itself the finding. Weighted conformal can make coverage less reliable for any single calibration set.

### Optional: prognostic check of risk tiers

Link NHANES to the public-use mortality files [40] and test whether risk tiers predict later mortality with Cox models and IPCW concordance [41]. Low novelty (Section 5). Our extract drops the survey identifier on purpose, so the fetch script must change; NCHS perturbs some follow-up times; the death count is unverified; NCHS pages disagree on a 2019 or 2022 follow-up end.

---

## 9. Data, tools and cost

| Item | Source | Cost |
|---|---|---|
| DDXPlus | Already local (test split, 134,529 patients) [18] | Free |
| NHANES 2011–2018 | CDC public use, already fetched; mortality linkage for the optional check [40] | Free |
| Conformal | `crepes` (class-conditional) [15]; MAPIE [16]; or our own implementation | Free |
| Survival metrics (optional) | scikit-survival [41] | Free |
| Neural models | Small networks; CPU is sufficient (laptop check below) | Free |
| Optional comparison | TabPFN [39] (license not checked) | Free, verify terms |

Library capabilities above come from documentation search results, not installation tests.

**Laptop check.** Measured on the project laptop (HP Victus 15, Intel Core i5-13420H with 8 cores and 12 threads, 15.6 GB RAM, NVIDIA RTX 3050 6 GB, 157 GB free disk): a stand-in network of the planned size (about 157,000 parameters, attention set encoder with two layers, latent layer, disease and answer-prediction heads) trained on random data at 0.18 s per batch of 256 on the CPU alone. For a DDXPlus-sized training set (about 94,000 patients) that is about 67 s per pass, about 33 minutes for one network over 30 passes, and about 2.8 hours for a five-network ensemble. The installed PyTorch build is CPU-only; a CUDA build would let the RTX 3050 train faster (not measured). These timings use random data and a guessed architecture while other project services were running, so real figures will differ. The models are small enough that no paid computing is needed.

---

## 10. Risks, claims and phases

**Risks.**
1. DDXPlus is synthetic and saturated on accuracy. Good results do not show clinical validity.
2. No Pakistani validation. All guarantees apply to the calibration population only.
3. Custom models may only match baselines. We state this in advance and judge on the other axes.
4. Neural information gain is approximate and may rank questions poorly. We check it against exact information gain from a Bayesian-network reference.
5. M2's targets are prevalent disease. It is a screening model, not an incident-risk predictor.
6. Prior work is close (C-IP, CardioMeta, NHANES conformal papers). The positioning table must stay visible.
7. Small per-class calibration sets in the deployed model give large sets.

**Will claim:** purpose-built, explainable models evaluated for calibration, safety and shift; per-disease conformal coverage; a stopping design that keeps the guarantee; an honest transport audit.
**Will not claim:** a new theorem, first-of-its-kind status, clinical validity, accuracy gains over XGBoost, or performance on Pakistani patients.

**Phases** (effort is a rough estimate to revise once scope is agreed).

| Phase | Work | Relative effort |
|---|---|---|
| 1 | Data splits and conformal core (scores, class-conditional calibration) with unit tests; apply to deployed model | Small |
| 2 | E1 on DDXPlus and deployed model | Medium |
| 3 | M1 neural model, Bayesian baselines, V-IP-style comparison and ablations | Large |
| 4 | E2 simulator, policies and stopping-design check | Medium |
| 5 | M2 build, leakage audit, temporal and subgroup validation | Large |
| 6 | E3 transport audit; optional mortality check; write-up | Medium |

---

## 11. Verification status of the sources

- **Opened or read in this research:** NCHS page excerpts and codebook snippets; the C-IP abstract page and about the first 40,000 characters of its HTML (the rest, including its stopping-criteria appendix, came from a summary).
- **Read at search-snippet level only:** all other items. Confirm exact numbers against the paper before quoting.
- **Not independently verified:** DDxT figures for AARLC and BASD (self-reported), the Research Square preprint (not peer-reviewed), MAPIE and crepes feature claims, TabPFN's license, and the 2025–2026 preprints.
- **Not found in searches:** a paper combining a partial-observation neural model, a severity-aware loss and class-conditional conformal sets on DDXPlus, and a residual-on-published-score model. This is not proof they do not exist.

---

## 12. Models, methods and datasets with their source papers

**A. The two models we build, and the parts inside them**

| Model or method | What it does for us | Source paper (full title) | Authors and venue | Check |
|---|---|---|---|---|
| M1 part: Partial VAE with information gain (EDDI) | Reads any set of answers so far, estimates the missing answers, ranks the next question | [EDDI: Efficient Dynamic Discovery of High-Value Information with Partial VAE](https://arxiv.org/abs/1809.11142) | Ma, Tschiatschek, Palla, Hernández-Lobato, Nowozin, Zhang. ICML 2019 | seen in search results |
| M1 part: Variational Autoencoder with Arbitrary Conditioning (VAEAC) | Lets the model work from any subset of answers | [Variational Autoencoder with Arbitrary Conditioning](https://arxiv.org/abs/1806.02382) | Ivanov, Figurnov, Vetrov. ICLR 2019 | seen in search results |
| M1 part: Set Transformer | Attention encoder that reads answers in any order | [Set Transformer: A Framework for Attention-based Permutation-Invariant Neural Networks](https://arxiv.org/pdf/1810.00825v2) | Lee et al. 2019 (venue not confirmed in our search) | arXiv listing confirmed |
| M1 part: Deep Sets (simpler alternative encoder) | Fallback encoder if the attention version is not needed | Deep Sets | Zaheer et al. NeurIPS 2017 | citation from memory |
| M1 part: Deep ensemble | Several networks whose disagreement measures uncertainty | [Simple and Scalable Predictive Uncertainty Estimation using Deep Ensembles](https://arxiv.org/pdf/1612.01474) | Lakshminarayanan, Pritzel, Blundell. NeurIPS 2017 | arXiv listing confirmed |
| M1 part: Temperature scaling | Corrects over-confident probabilities | [On Calibration of Modern Neural Networks](https://arxiv.org/abs/1706.04599) | Guo, Pleiss, Sun, Weinberger. ICML 2017 | not confirmed in search |
| M2 part: Neural Additive Model (NAM) | One small network per measurement, so each effect can be inspected | [Neural Additive Models: Interpretable Machine Learning with Neural Nets](https://arxiv.org/abs/2004.13912) | Agarwal et al. NeurIPS 2021 | seen in search results |
| M2 part: Monotone lattice / calibrated look-up tables | Guarantees medical common sense (for example risk never falls with age) | [Monotonic Calibrated Interpolated Look-Up Tables](https://jmlr.csail.mit.edu/papers/volume17/15-243/15-243.pdf) | Gupta et al. Journal of Machine Learning Research 17, 2016 | seen in search results |
| M2 part: GA2M (explainable additive model with pairwise terms) | Showed why inspectable shapes matter in medicine | [Intelligible Models for HealthCare: Predicting Pneumonia Risk and Hospital 30-day Readmission](https://www.microsoft.com/en-us/research/?p=393368) | Caruana et al. KDD 2015 | seen in search results |
| M2 part: Multi-head shared-encoder risk model | One model for diabetes, heart and kidney together | [CardioMeta: Calibrated Multi-Task Prediction of Diabetes, Hypertension, and Cardiovascular Disease Across Population and EHR Data](https://arxiv.org/abs/2607.15721) | Hossain, Shayoni, Mridha, Shin. arXiv preprint, 2026 | seen in search results |
| M2 part: Survey-design bootstrap (Rao-Wu) | Honest intervals for NHANES survey data | Resampling Inference with Complex Survey Data | Rao, Wu. Journal of the American Statistical Association 83, 1988 | citation from memory |
| M2 framing: Cardiovascular-kidney-metabolic (CKM) syndrome | Medical reason for modelling the three conditions together | [Cardiovascular-Kidney-Metabolic Health: A Presidential Advisory From the American Heart Association](https://professional.heart.org/en/guidelines-statements/cardiovascularkidneymetabolic-health-a-presidential-advisory-from-the-americancir0000000000001184) | Ndumele et al. Circulation 148, 2023 | seen in search results |

**B. Models we compare against**

| Model or method | What it does for us | Source paper (full title) | Authors and venue | Check |
|---|---|---|---|---|
| XGBoost (gradient-boosted trees) | Main baseline for diagnosis and risk; also our current model | [XGBoost: A Scalable Tree Boosting System](https://arxiv.org/abs/1603.02754) | Chen, Guestrin. KDD 2016 | arXiv listing confirmed |
| Logistic regression | Simple statistical baseline | Standard statistical model, no single source paper | - | n/a |
| Naive Bayes and tree-augmented Bayesian network | Interpretable baseline and exact reference for question ranking | Bayesian Network Classifiers | Friedman, Geiger, Goldszmidt. Machine Learning 29, 1997 | citation from memory |
| Noisy-OR causal diagnosis network | Classic medical diagnosis network, used as a baseline | [Unsupervised Learning of Noisy-Or Bayesian Networks](https://proceedings.mlr.press/r11/halpern13a.html) | Halpern, Sontag. UAI 2013 | seen in search results |
| Counterfactual diagnosis | Published causal diagnosis method; background and exploratory test | [Improving the accuracy of medical diagnosis with causal machine learning](https://pmc.ncbi.nlm.nih.gov/articles/PMC7419549) | Richens, Lee, Johri. Nature Communications 11, 2020 | seen in search results |
| Variational Information Pursuit (V-IP) | Neural question-chooser, comparison for the interview | [Variational Information Pursuit for Interpretable Predictions](https://arxiv.org/abs/2302.02876) | Chattopadhyay, Chan, Haeffele, Geman, Vidal. ICLR 2023 | seen in search results |
| GSMRL (reinforcement-learning feature acquisition) | Learned question policy, comparison for the interview | [Active Feature Acquisition with Generative Surrogate Models](https://arxiv.org/abs/2010.02433) | Li, Oliva. ICML 2021 | seen in search results |
| DDxT (generative transformer) | Deep model for differential diagnosis on DDXPlus | [DDxT: Deep Generative Transformer Models for Differential Diagnosis](https://arxiv.org/abs/2312.01242) | Alam, Raff et al. 2023 | seen in search results |
| Transformer multi-label diagnosis | Further deep comparison on DDXPlus | [Automatic Differential Diagnosis using Transformer-Based Multi-Label Sequence Classification](https://arxiv.org/abs/2408.15827) | arXiv 2024 | seen in search results |
| AARLC and BASD (reinforcement-learning diagnosis baselines) | Published DDXPlus baselines | [DDXPlus: A New Dataset For Automatic Medical Diagnosis](https://arxiv.org/abs/2205.09148) | Fansi Tchango, Goel, Wen, Martel, Ghosn. NeurIPS Datasets and Benchmarks 2022 | seen in search results |
| TabPFN (pre-trained table model, optional) | Optional stronger comparison on small tables | [Accurate predictions on small data with a tabular foundation model](https://pubmed.ncbi.nlm.nih.gov/39780007/) | Hollmann et al. Nature 2025 | seen in search results |
| Conformal Information Pursuit (C-IP) | Closest existing work on conformal question-asking | [Conformal Information Pursuit for Interactively Guiding Large Language Models](https://arxiv.org/abs/2507.03279) | Chan, Ge, Dobriban, Hassani, Vidal. arXiv preprint, 2025 | seen in search results |

**C. Methods behind the promise and the shift tests**

| Model or method | What it does for us | Source paper (full title) | Authors and venue | Check |
|---|---|---|---|---|
| Split conformal prediction | Turns a model into a list of diseases with a checkable promise | [A Gentle Introduction to Conformal Prediction and Distribution-Free Uncertainty Quantification](https://arxiv.org/abs/2107.07511) | Angelopoulos, Bates. 2021 | seen in search results |
| APS score | Adaptive list sizes, one conformal scoring rule we test | Classification with Valid and Adaptive Coverage | Romano, Sesia, Candès. NeurIPS 2020 | seen in search results |
| RAPS score | Regularised version giving shorter lists | [Uncertainty Sets for Image Classifiers using Conformal Prediction](https://arxiv.org/abs/2009.14193) | Angelopoulos, Bates, Malik, Jordan. 2020 preprint (year differs between sources) | seen in search results |
| Class-conditional (Mondrian) and Clustered conformal | Separate promise for each disease, including rare ones | Class-Conditional Conformal Prediction With Many Classes | Ding et al. NeurIPS 2023 | citation from memory |
| Conformal prediction for long-tailed classes | Handles rare diseases with little data | [Conformal Prediction for Long-Tailed Classification](https://arxiv.org/abs/2507.06867) | arXiv 2025 | seen in search results |
| Weighted conformal prediction | Keeps the promise when the patient mix changes | [Conformal Prediction Under Covariate Shift](https://arxiv.org/abs/1904.06019) | Tibshirani, Barber, Candès, Ramdas. NeurIPS 2019 | seen in search results |
| Label-shift conformal prediction | Promise when disease frequencies change | [Distribution-free uncertainty quantification for classification under label shift](https://arxiv.org/abs/2103.03323) | Podkopaev, Ramdas. UAI 2021 | seen in search results |
| Bounded conditional-shift conformal prediction | Guards against outcome-definition changes | [Not all distributional shifts are equal](https://arxiv.org/abs/2402.13042) | arXiv 2402.13042 | seen in search results |
| Model updating (intercept and slope recalibration) | Baseline fix when a model moves to a new population | [Updating methods improved the performance of a clinical prediction model in new patients](https://researchinformation.umcutrecht.nl/en/publications/updating-methods-improved-the-performance-of-a-clinical-predictio/) | Janssen, Moons, Kalkman, Grobbee, Vergouwe. Journal of Clinical Epidemiology 61, 2008 | seen in search results |

**D. Datasets**

| Model or method | What it does for us | Source paper (full title) | Authors and venue | Check |
|---|---|---|---|---|
| DDXPlus (49 diseases, 134,529 simulated patients) | Training and testing the diagnosis model and the interview | [DDXPlus: A New Dataset For Automatic Medical Diagnosis](https://arxiv.org/abs/2205.09148) | Fansi Tchango, Goel, Wen, Martel, Ghosn. NeurIPS Datasets and Benchmarks 2022 | seen in search results |
| NHANES 2011-2018 (22,807 adults) | Training and testing the risk model | National Health and Nutrition Examination Survey data | CDC, National Center for Health Statistics (recorded in data/nhanes/PROVENANCE.json) | from our provenance file |

**How to read the Check column.** *arXiv listing confirmed* means the paper's arXiv record appeared in our searches. *Seen in search results* means title, authors and venue came from search results, not from reading the paper. *Not confirmed in search* means the paper did not appear in our searches. *Citation from memory* means it is a well-known paper we have not checked. Verify these before quoting.

---

## References

1. Van Calster B, McLernon DJ, van Smeden M, Wynants L, Steyerberg EW. Calibration: the Achilles heel of predictive analytics. *BMC Medicine* 17:230 (2019). *(citation only)*
2. Angelopoulos AN, Bates S. A gentle introduction to conformal prediction and distribution-free uncertainty quantification. https://arxiv.org/abs/2107.07511
3. Romano Y, Sesia M, Candès E. Classification with valid and adaptive coverage. *NeurIPS* 2020. *(citation only)*
4. Angelopoulos A, Bates S, Malik J, Jordan MI. Uncertainty sets for image classifiers using conformal prediction (RAPS). https://arxiv.org/abs/2009.14193
5. Tibshirani RJ, Barber RF, Candès EJ, Ramdas A. Conformal prediction under covariate shift. *NeurIPS* 2019. https://arxiv.org/abs/1904.06019
6. Not all distributional shifts are equal (bounded conditional shift). https://arxiv.org/abs/2402.13042
7. Podkopaev A, Ramdas A. Distribution-free uncertainty quantification for classification under label shift. *UAI* 2021. https://arxiv.org/abs/2103.03323
8. Matabuena M, et al. Screening for diabetes mellitus in the U.S. population using neural network models and complex survey designs. https://arxiv.org/abs/2403.19752
9. Conformal prediction sets for undiagnosed diabetes and multi-task comparison (NHANES, preprint). https://www.researchsquare.com/article/rs-10708560/latest
10. Ding T, et al. Class-conditional conformal prediction with many classes (Clustered CP). *NeurIPS* 2023. *(citation only)*
11. Conformal prediction for long-tailed classification. https://arxiv.org/abs/2507.06867
12. Candès E, Lei L, Ren Z. Conformalized survival analysis. *JRSS-B* 2023. https://arxiv.org/abs/2103.09763
13. Sesia M, Svetnik V. Doubly robust conformalized survival analysis with right-censored data. https://arxiv.org/abs/2412.09729
14. Shin J, Lee CH, Kang S. Weighted conformal prediction for survival analysis under covariate shift (preprint). https://arxiv.org/abs/2512.03738
15. Boström H. crepes. https://pypi.org/project/crepes/
16. MAPIE: an open-source library for distribution-free uncertainty quantification. https://arxiv.org/abs/2207.12274
17. Chan KHR, Ge Y, Dobriban E, Hassani H, Vidal R. Conformal information pursuit for interactively guiding large language models. arXiv preprint. https://arxiv.org/abs/2507.03279
18. Fansi Tchango A, Goel R, Wen Z, Martel J, Ghosn J. DDXPlus: a new dataset for automatic medical diagnosis. *NeurIPS Datasets and Benchmarks* 2022. https://arxiv.org/abs/2205.09148
19. Towards trustworthy automatic diagnosis systems by emulating doctors' reasoning with deep reinforcement learning. *NeurIPS* 2022. https://arxiv.org/abs/2210.07198
20. DDxT: deep generative transformer models for differential diagnosis. https://arxiv.org/abs/2312.01242
21. Automatic differential diagnosis using transformer-based multi-label sequence classification. https://arxiv.org/abs/2408.15827
22. Richens JG, Lee CM, Johri S. Improving the accuracy of medical diagnosis with causal machine learning. *Nature Communications* 11:3923 (2020). https://pmc.ncbi.nlm.nih.gov/articles/PMC7419549
23. Halpern Y, Sontag D. Unsupervised learning of noisy-OR Bayesian networks. *UAI* 2013. https://proceedings.mlr.press/r11/halpern13a.html
24. Dedieu A, et al. Learning noisy-OR Bayesian networks with max-product belief propagation (2023). https://arxiv.org/abs/2302.00099
25. Chattopadhyay A, Chan KHR, Haeffele B, Geman D, Vidal R. Variational information pursuit for interpretable predictions. *ICLR* 2023. https://arxiv.org/abs/2302.02876
26. Li Y, Oliva J. Active feature acquisition with generative surrogate models. *ICML* 2021. https://arxiv.org/abs/2010.02433
27. Guan J, Baral C. Bayesian experimental design for interactive diagnosis. https://arxiv.org/abs/2110.08393
28. ProbMedTOD: Bayesian-network-guided dialogue for patient history taking (snippet-level). https://arxiv.org/abs/2611.24535
29. Agarwal R, et al. Neural additive models: interpretable machine learning with neural nets. *NeurIPS* 2021. https://arxiv.org/abs/2004.13912
30. Caruana R, et al. Intelligible models for healthcare: predicting pneumonia risk and hospital 30-day readmission. *KDD* 2015. https://www.microsoft.com/en-us/research/?p=393368
31. Gupta M, et al. Monotonic calibrated interpolated look-up tables. *JMLR* 17 (2016). https://jmlr.csail.mit.edu/papers/volume17/15-243/15-243.pdf
32. Monotonic constraints in bladder cancer recurrence prediction (2026 preprint). https://arxiv.org/pdf/2610.00858
33. Janssen KJM, Moons KGM, Kalkman CJ, Grobbee DE, Vergouwe Y. Updating methods improved the performance of a clinical prediction model in new patients. *J Clin Epidemiol* 61:76–86 (2008). https://researchinformation.umcutrecht.nl/en/publications/updating-methods-improved-the-performance-of-a-clinical-predictio/
34. Comparison of neural network survival models with the Pooled Cohort Equations. https://pmc.ncbi.nlm.nih.gov/articles/PMC9872364
35. Hossain SMA, Shayoni RK, Mridha MF, Shin J. CardioMeta: calibrated multi-task prediction of diabetes, hypertension and cardiovascular disease across population and EHR data. arXiv 2607.15721. https://arxiv.org/abs/2607.15721
36. Ndumele CE, et al. Cardiovascular-kidney-metabolic health: a presidential advisory from the American Heart Association. *Circulation* 148:1606–1635 (2023). https://professional.heart.org/en/guidelines-statements/cardiovascularkidneymetabolic-health-a-presidential-advisory-from-the-americancir0000000000001184
37. Advancing risk prediction for cardiovascular disease: the AHA PREVENT equations (editorial). https://www.aafp.org/afp/2025/0200/editorial-aha-prevent-equations
38. Grinsztajn L, Oyallon E, Varoquaux G. Why do tree-based models still outperform deep learning on typical tabular data? *NeurIPS* 2022. https://arxiv.org/abs/2207.08815
39. Hollmann N, et al. Accurate predictions on small data with a tabular foundation model. *Nature* (2025). https://pubmed.ncbi.nlm.nih.gov/39780007/
40. NCHS. Public-use linked mortality files. https://www.cdc.gov/nchs/data-linkage/mortality-public.htm
41. scikit-survival evaluation metrics. https://scikit-survival.readthedocs.io/en/latest/api/metrics.html
42. Ma C, Tschiatschek S, Palla K, Hernández-Lobato JM, Nowozin S, Zhang C. EDDI: efficient dynamic discovery of high-value information with partial VAE. *ICML* 2019. https://arxiv.org/abs/1809.11142
43. Ivanov O, Figurnov M, Vetrov D. Variational autoencoder with arbitrary conditioning. *ICLR* 2019. https://arxiv.org/abs/1806.02382
44. Chen T, Guestrin C. XGBoost: a scalable tree boosting system. *KDD* 2016. https://arxiv.org/abs/1603.02754
45. Lee J, et al. Set Transformer: a framework for attention-based permutation-invariant neural networks. 2019. https://arxiv.org/pdf/1810.00825v2
46. Lakshminarayanan B, Pritzel A, Blundell C. Simple and scalable predictive uncertainty estimation using deep ensembles. *NeurIPS* 2017. https://arxiv.org/pdf/1612.01474
47. Guo C, Pleiss G, Sun Y, Weinberger KQ. On calibration of modern neural networks. *ICML* 2017. https://arxiv.org/abs/1706.04599 *(not confirmed in search)*
48. Lundberg SM, Lee S-I. A unified approach to interpreting model predictions. *NeurIPS* 2017. https://arxiv.org/abs/1705.07874 *(not confirmed in search)*
49. Friedman N, Geiger D, Goldszmidt M. Bayesian network classifiers. *Machine Learning* 29 (1997). *(citation from memory)*
50. Zaheer M, et al. Deep Sets. *NeurIPS* 2017. *(citation from memory)*
51. Rao JNK, Wu CFJ. Resampling inference with complex survey data. *JASA* 83 (1988). *(citation from memory)*
