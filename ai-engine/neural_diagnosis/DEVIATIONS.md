# Deviations from the spec (ch4_algorithms.tex, "Neural Diagnosis Model with Partial Answers" / "Prediction Sets and Adaptive Interview")

This is a lightweight, speed-first build. Everything below differs from, or is missing from, the spec.

## Data
- Uses the DDXPlus **release_test_patients** file (134,529 patients, all 49 diseases), not the 1.3M-patient training release. Split by patient, random 70/10/10/10: train 94,170, val 13,453, cal 13,453, test 13,453.
- A "question" is one distinct evidence string (504 of them, e.g. `E_54_@_V_161`), each a binary present/absent feature, not one of the 223 base questions with multi-valued answers. The "question group" is the base code (`E_54`, 223 groups). Recorded evidences are the present answers; any asked-but-unrecorded evidence is answered 0. The interview can therefore ask about individual answer values, which a real clinician would not.
- Severity: level 1 is the most severe (checked, see RUNLOG), so the spec weight w_d = 1 + gamma(5-s)/4 was used unchanged.

## Model
- Plain `nn.TransformerEncoder` (2 pre-norm blocks, d=64, 4 heads, FF 128, no positional encoding, padding mask), attention pooling + mean pooling, latent 32. No Set-Transformer inducing points / PMA.
- Age is binned in 5-year bins (22 bins); age and sex are two extra tokens.
- Hidden-answer BCE is summed over all non-shown features (including every absent one), not only "recorded but hidden" ones.
- Masking: shown positives = initial complaint + a random fraction u^2 of the present answers (20% of samples show all); half of samples also show up to 40 random absent answers.
- **gamma=1.0, lambda=0.02, beta=0.002 were fixed by hand and NOT tuned on validation** (spec says chosen on validation). No hyperparameter search was run.
- K=3 members, 10 epochs each (seeds 1000-1002), AdamW lr 2e-3 one-cycle, batch 256. Trained on the RTX 3050 (not laptop CPU).
- One temperature (grid 0.4-4.0) fitted on validation random-mask states, using the ensemble-mean probability.

## Conformal
- Only the 1 - p_c score was run; APS/RAPS comparison was dropped.
- Diseases with < 10 calibration patients get an infinite threshold (always listed, as in the spec). Only Bronchiolitis is affected in all 3 splits. This inflates every list by up to one disease. (A first version pooled their scores instead of listing them always; that gave 0.13-0.29 coverage for Ebola/Bronchiolitis, see RUNLOG.) No clustering by score similarity.
- Empty sets are given the top-1 disease (only adds members). The pre-fix empty rate is stored in the JSON.
- Per-disease 95% Clopper-Pearson intervals are in the JSON.

## Interview
- Policies: random and greedy EIG only. Fixed order, two-step lookahead, conformal-set-size, VIP and severity-weighted EIG were dropped.
- Greedy EIG is approximated: candidates are the 48 unasked features with the most uncertain decoder answer (p(1-p)); EIG for those is computed by re-encoding with each answer added, using **ensemble member 0 only**. The stopping posterior (>= tau = 0.90) uses the full calibrated ensemble. Stopping never uses conformal thresholds.
- Calibration for the interview: class-capped sample (<= 150 per disease, ~6,900 patients) of the calibration split plus the validation patients not used for temperature fitting. Evaluation: class-capped test sample (<= 40 per disease, ~1,900 patients); rare diseases have fewer. tau was not tuned.
- Temperature for the interview is refit per policy on interview-final states of 3,000 natural-mix validation patients (one refit round; the stopping rule then uses the refit T). T = 0.9 random, ~1.5 greedy, versus 0.85 from random masks.
- Three independent patient splits, each with its own K=3 ensemble (summary in `diagnosis_multi_split_summary.json`); the main JSON is split 0. XGBoost/naive Bayes are retrained per split.
- The evaluation sample is class-balanced, so "top1 after interview" and the posterior are not on the natural disease mix.

## Baselines
- XGBoost (120 rounds, depth 6, GPU, trained on 2 random positives-only masked copies of train, shown sizes 3/10/20/all) and custom Gaussian(age)/Bernoulli naive Bayes (marginalises unshown features). No logistic regression, TAN, or published RL baselines. "answers shown" = initial complaint plus random present answers to a total of 3 / 10 / all present answers (absent answers not shown).
- The disease-mix shift check is a quick resampling of test predictions (see `extra` in the JSON), not a full study.
