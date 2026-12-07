# MedPilot AI: What We Are Adding, and Why

A plain-language summary of our proposed approach. A longer technical version with all details is in `NOVELTY_PROPOSAL.docx`.

---

## 1. The problem in simple words

MedPilot AI already predicts disease risk and suggests diagnoses. Testing it showed a different problem from accuracy: **trust**.

- The system gives a number, but not a reliable sense of **how sure it should be**. A model that says "80%" is sometimes right far less often than that.
- When we tried a model built on one group of people on a different group, its numbers became unreliable. Our own tests showed this.
- We have no patient data from Pakistan to check against.

So the question for this project is: **can we build models that know when they are unsure, ask good questions, and come with a promise we can check?**

---

## 2. The idea in one sentence

We build **two custom models** (one for diagnosis, one for risk) and add a **checking layer** that turns their guesses into honest, testable answers.

---

## 3. The pieces, explained simply

### Piece 1: A custom diagnosis model (M1)

- It reads whatever symptoms and answers we have **so far**, even if only a few.
- It also **guesses the answers we have not collected yet**. This is what lets it decide what to ask next.
- It pays **extra attention to dangerous diseases**. Missing a heart attack costs more than missing a cold, so the model is trained to treat those mistakes as more serious.
- It reports **how unsure it is**, by combining several copies of the model and checking whether they agree.

*Trained on:* DDXPlus, a public practice dataset of 134,529 simulated patients covering 49 diseases.

### Piece 2: A list of possible diseases, with a promise

Instead of giving one answer, the system gives a **short list of possible diseases**. The list is built so that the true disease is on it **at least 9 times out of 10** (we can choose this level).

- If the picture is clear, the list is short: one disease.
- If the picture is vague, the list is longer. That is the system saying "I need more information", which is better than guessing confidently.
- We check the promise **separately for each disease**, so a rare and dangerous disease is not hidden by good results on common ones.

This uses a method called **conformal prediction**. The promise is checked on patients the model has not seen, and it holds when future patients resemble those test patients.

### Piece 3: Asking smart questions

Like the game "20 Questions", the system picks the **most useful next question**: the one that most reduces its uncertainty about the diagnosis. It stops when it is confident enough.

- We compare it against **asking random questions**, **asking in a fixed order**, and **published methods**.
- We measure how many questions each needs to reach the same quality of answer.
- We also check that stopping early does not break the promise from Piece 2.

### Piece 4: A custom risk model (M2)

One model that covers **diabetes, heart disease and kidney disease together**, because they often occur together and share causes.

- It follows **medical common sense**: for example, getting older never lowers the predicted risk. The model cannot break these rules.
- It **does not cheat**: when predicting diabetes, it is not allowed to use the very test (blood sugar) that defines diabetes.
- It accounts for how the US national health survey (NHANES, 22,807 adults) was sampled, so the results represent the population and not just the people who happened to be surveyed.

### Piece 5: Does it still work on a different group of people?

We test our models on **different people and different time periods** than they learned from, and report honestly when the promise from Piece 2 holds and when it breaks. This matters because our hospital will not look exactly like any public dataset.

---

## 4. Why this approach

- **Basic models are good at accuracy, weak at honesty.** Standard tools already do well on small medical tables, so more complex models do not help on accuracy alone. What is missing is knowing when to trust the answer.
- **Everything is free and public.** All data, software and computing needs are free.

---

## 5. How we will judge success

Accuracy is already high on this kind of data, so we do **not** rely on it. We measure:

1. Does the list of diseases contain the true one as often as promised, for each disease?
2. Does the model catch the **dangerous** diseases?
3. Are its probabilities **honest** (when it says 70%, is it right about 70% of the time)?
4. How many **questions** does it need?
5. Does it still work on **different groups and time periods**?

We agree on the pass marks with the supervisor **before** running the experiments, and we report failures too.

---

## 6. Honest limits

- The diagnosis data is **simulated**, and none of our data is from Pakistani patients. Our results show the method works, not that it is clinically proven.
- The promise only holds for patients who resemble the test patients.
- Similar ideas exist. The closest are EDDI (asking questions using a learned model), Conformal Information Pursuit (conformal sets for asking questions) and CardioMeta (one model for several heart and metabolic conditions). **We do not claim to be first.** Our contribution is putting these together for diagnosis, with safety checks for each disease, and testing honestly.
- The custom models may only match, not beat, standard models on accuracy. We say this in advance.

---

## 7. Plan in six steps

1. Set up the data splits and the promise-checking tool (small).
2. Build and test the disease lists on the existing model and on DDXPlus (medium).
3. Build the custom diagnosis model and compare with standard ones (large).
4. Build the question-asking system and test it (medium).
5. Build the custom risk model and test it on later years and subgroups (large).
6. Test on different groups, write up the results (medium).

---

## 8. The models we use, with names and source papers

**A. The two models we build, and the parts inside them**

| Model or method | What it does for us | Source paper (full title) | Authors and venue |
|---|---|---|---|
| M1 part: Partial VAE with information gain (EDDI) | Reads any set of answers so far, estimates the missing answers, ranks the next question | [EDDI: Efficient Dynamic Discovery of High-Value Information with Partial VAE](https://arxiv.org/abs/1809.11142) | Ma, Tschiatschek, Palla, Hernández-Lobato, Nowozin, Zhang. ICML 2019 |
| M1 part: Variational Autoencoder with Arbitrary Conditioning (VAEAC) | Lets the model work from any subset of answers | [Variational Autoencoder with Arbitrary Conditioning](https://arxiv.org/abs/1806.02382) | Ivanov, Figurnov, Vetrov. ICLR 2019 |
| M1 part: Set Transformer | Attention encoder that reads answers in any order | [Set Transformer: A Framework for Attention-based Permutation-Invariant Neural Networks](https://arxiv.org/pdf/1810.00825v2) | Lee et al. 2019 (venue not confirmed in our search) |
| M1 part: Deep Sets (simpler alternative encoder) | Fallback encoder if the attention version is not needed | Deep Sets | Zaheer et al. NeurIPS 2017 |
| M1 part: Deep ensemble | Several networks whose disagreement measures uncertainty | [Simple and Scalable Predictive Uncertainty Estimation using Deep Ensembles](https://arxiv.org/pdf/1612.01474) | Lakshminarayanan, Pritzel, Blundell. NeurIPS 2017 |
| M1 part: Temperature scaling | Corrects over-confident probabilities | [On Calibration of Modern Neural Networks](https://arxiv.org/abs/1706.04599) | Guo, Pleiss, Sun, Weinberger. ICML 2017 |
| M2 part: Neural Additive Model (NAM) | One small network per measurement, so each effect can be inspected | [Neural Additive Models: Interpretable Machine Learning with Neural Nets](https://arxiv.org/abs/2004.13912) | Agarwal et al. NeurIPS 2021 |
| M2 part: Monotone lattice / calibrated look-up tables | Guarantees medical common sense (for example risk never falls with age) | [Monotonic Calibrated Interpolated Look-Up Tables](https://jmlr.csail.mit.edu/papers/volume17/15-243/15-243.pdf) | Gupta et al. Journal of Machine Learning Research 17, 2016 |
| M2 part: GA2M (explainable additive model with pairwise terms) | Showed why inspectable shapes matter in medicine | [Intelligible Models for HealthCare: Predicting Pneumonia Risk and Hospital 30-day Readmission](https://www.microsoft.com/en-us/research/?p=393368) | Caruana et al. KDD 2015 |
| M2 part: Multi-head shared-encoder risk model | One model for diabetes, heart and kidney together | [CardioMeta: Calibrated Multi-Task Prediction of Diabetes, Hypertension, and Cardiovascular Disease Across Population and EHR Data](https://arxiv.org/abs/2607.15721) | Hossain, Shayoni, Mridha, Shin. arXiv preprint, 2026 |
| M2 part: Survey-design bootstrap (Rao-Wu) | Honest intervals for NHANES survey data | Resampling Inference with Complex Survey Data | Rao, Wu. Journal of the American Statistical Association 83, 1988 |
| M2 framing: Cardiovascular-kidney-metabolic (CKM) syndrome | Medical reason for modelling the three conditions together | [Cardiovascular-Kidney-Metabolic Health: A Presidential Advisory From the American Heart Association](https://professional.heart.org/en/guidelines-statements/cardiovascularkidneymetabolic-health-a-presidential-advisory-from-the-americancir0000000000001184) | Ndumele et al. Circulation 148, 2023 |

**B. Models we compare against**

| Model or method | What it does for us | Source paper (full title) | Authors and venue |
|---|---|---|---|
| XGBoost (gradient-boosted trees) | Main baseline for diagnosis and risk; also our current model | [XGBoost: A Scalable Tree Boosting System](https://arxiv.org/abs/1603.02754) | Chen, Guestrin. KDD 2016 |
| Logistic regression | Simple statistical baseline | Standard statistical model, no single source paper | - |
| Naive Bayes and tree-augmented Bayesian network | Interpretable baseline and exact reference for question ranking | Bayesian Network Classifiers | Friedman, Geiger, Goldszmidt. Machine Learning 29, 1997 |
| Noisy-OR causal diagnosis network | Classic medical diagnosis network, used as a baseline | [Unsupervised Learning of Noisy-Or Bayesian Networks](https://proceedings.mlr.press/r11/halpern13a.html) | Halpern, Sontag. UAI 2013 |
| Counterfactual diagnosis | Published causal diagnosis method; background and exploratory test | [Improving the accuracy of medical diagnosis with causal machine learning](https://pmc.ncbi.nlm.nih.gov/articles/PMC7419549) | Richens, Lee, Johri. Nature Communications 11, 2020 |
| Variational Information Pursuit (V-IP) | Neural question-chooser, comparison for the interview | [Variational Information Pursuit for Interpretable Predictions](https://arxiv.org/abs/2302.02876) | Chattopadhyay, Chan, Haeffele, Geman, Vidal. ICLR 2023 |
| GSMRL (reinforcement-learning feature acquisition) | Learned question policy, comparison for the interview | [Active Feature Acquisition with Generative Surrogate Models](https://arxiv.org/abs/2010.02433) | Li, Oliva. ICML 2021 |
| DDxT (generative transformer) | Deep model for differential diagnosis on DDXPlus | [DDxT: Deep Generative Transformer Models for Differential Diagnosis](https://arxiv.org/abs/2312.01242) | Alam, Raff et al. 2023 |
| Transformer multi-label diagnosis | Further deep comparison on DDXPlus | [Automatic Differential Diagnosis using Transformer-Based Multi-Label Sequence Classification](https://arxiv.org/abs/2408.15827) | arXiv 2024 |
| AARLC and BASD (reinforcement-learning diagnosis baselines) | Published DDXPlus baselines | [DDXPlus: A New Dataset For Automatic Medical Diagnosis](https://arxiv.org/abs/2205.09148) | Fansi Tchango, Goel, Wen, Martel, Ghosn. NeurIPS Datasets and Benchmarks 2022 |
| TabPFN (pre-trained table model, optional) | Optional stronger comparison on small tables | [Accurate predictions on small data with a tabular foundation model](https://pubmed.ncbi.nlm.nih.gov/39780007/) | Hollmann et al. Nature 2025 |
| Conformal Information Pursuit (C-IP) | Closest existing work on conformal question-asking | [Conformal Information Pursuit for Interactively Guiding Large Language Models](https://arxiv.org/abs/2507.03279) | Chan, Ge, Dobriban, Hassani, Vidal. arXiv preprint, 2025 |

**C. Methods behind the promise and the shift tests**

| Model or method | What it does for us | Source paper (full title) | Authors and venue |
|---|---|---|---|
| Split conformal prediction | Turns a model into a list of diseases with a checkable promise | [A Gentle Introduction to Conformal Prediction and Distribution-Free Uncertainty Quantification](https://arxiv.org/abs/2107.07511) | Angelopoulos, Bates. 2021 |
| APS score | Adaptive list sizes, one conformal scoring rule we test | Classification with Valid and Adaptive Coverage | Romano, Sesia, Candès. NeurIPS 2020 |
| RAPS score | Regularised version giving shorter lists | [Uncertainty Sets for Image Classifiers using Conformal Prediction](https://arxiv.org/abs/2009.14193) | Angelopoulos, Bates, Malik, Jordan. 2020 preprint (year differs between sources) |
| Class-conditional (Mondrian) and Clustered conformal | Separate promise for each disease, including rare ones | Class-Conditional Conformal Prediction With Many Classes | Ding et al. NeurIPS 2023 |
| Conformal prediction for long-tailed classes | Handles rare diseases with little data | [Conformal Prediction for Long-Tailed Classification](https://arxiv.org/abs/2507.06867) | arXiv 2025 |
| Weighted conformal prediction | Keeps the promise when the patient mix changes | [Conformal Prediction Under Covariate Shift](https://arxiv.org/abs/1904.06019) | Tibshirani, Barber, Candès, Ramdas. NeurIPS 2019 |
| Label-shift conformal prediction | Promise when disease frequencies change | [Distribution-free uncertainty quantification for classification under label shift](https://arxiv.org/abs/2103.03323) | Podkopaev, Ramdas. UAI 2021 |
| Bounded conditional-shift conformal prediction | Guards against outcome-definition changes | [Not all distributional shifts are equal](https://arxiv.org/abs/2402.13042) | arXiv 2402.13042 |
| Model updating (intercept and slope recalibration) | Baseline fix when a model moves to a new population | [Updating methods improved the performance of a clinical prediction model in new patients](https://researchinformation.umcutrecht.nl/en/publications/updating-methods-improved-the-performance-of-a-clinical-predictio/) | Janssen, Moons, Kalkman, Grobbee, Vergouwe. Journal of Clinical Epidemiology 61, 2008 |

**D. Datasets**

| Model or method | What it does for us | Source paper (full title) | Authors and venue |
|---|---|---|---|
| DDXPlus (49 diseases, 134,529 simulated patients) | Training and testing the diagnosis model and the interview | [DDXPlus: A New Dataset For Automatic Medical Diagnosis](https://arxiv.org/abs/2205.09148) | Fansi Tchango, Goel, Wen, Martel, Ghosn. NeurIPS Datasets and Benchmarks 2022 |
| NHANES 2011-2018 (22,807 adults) | Training and testing the risk model | National Health and Nutrition Examination Survey data | CDC, National Center for Health Statistics (recorded in data/nhanes/PROVENANCE.json) |

---

## 9. Can this run on a laptop?

Yes. Everything is free, and the models are small. Measured on the project laptop (HP Victus 15, Intel Core i5-13420H with 8 cores and 12 threads, 15.6 GB RAM, NVIDIA RTX 3050 6 GB, 157 GB free disk): a stand-in network of the planned size (about 157,000 parameters, attention set encoder with two layers, latent layer, disease and answer-prediction heads) trained on random data at 0.18 s per batch of 256 on the CPU alone. For a DDXPlus-sized training set (about 94,000 patients) that is about 67 s per pass, about 33 minutes for one network over 30 passes, and about 2.8 hours for a five-network ensemble. The installed PyTorch build is CPU-only; a CUDA build would let the RTX 3050 train faster (not measured). These timings use random data and a guessed architecture while other project services were running, so real figures will differ. The models are small enough that no paid computing is needed.

---

## 10. Key sources

- Conformal prediction, an introduction: [Angelopoulos and Bates](https://arxiv.org/abs/2107.07511)
- The practice patient dataset: [DDXPlus](https://arxiv.org/abs/2205.09148)
- Asking the next best question with a learned model: [EDDI](https://arxiv.org/abs/1809.11142)
- Conformal sets for question asking (closest existing work): [Conformal Information Pursuit](https://arxiv.org/abs/2507.03279)
- One model for several heart and metabolic conditions: [CardioMeta](https://arxiv.org/abs/2607.15721)
- Conformal prediction when the population changes: [Tibshirani et al.](https://arxiv.org/abs/1904.06019)
- Why simple models still do well on small tables: [Grinsztajn et al.](https://arxiv.org/abs/2207.08815)
- Heart, kidney and metabolic disease as one connected problem: [American Heart Association advisory](https://professional.heart.org/en/guidelines-statements/cardiovascularkidneymetabolic-health-a-presidential-advisory-from-the-americancir0000000000001184)

The full reference list, with notes on how well each source was checked, is in the technical document.

---

## Glossary

- **Calibrated:** its stated probabilities match how often it is actually right.
- **Conformal prediction:** a method that turns a model's guess into a list with a checkable promise.
- **Information gain:** how much a question would reduce our uncertainty.
- **Ensemble:** several copies of a model, whose disagreement shows uncertainty.
- **NHANES:** a large US national health survey with lab results.
