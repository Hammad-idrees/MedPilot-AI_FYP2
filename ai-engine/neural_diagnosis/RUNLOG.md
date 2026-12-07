# RUNLOG (all commands run from `ai-engine/`, Python 3.12 venv, torch 2.14.1+cu126, RTX 3050, 4 CPU threads, <=2.5 GB GPU cap)

## Setup
- `python -m pip install pytest` (pytest was missing).
- Severity check: `release_conditions.json` stores `severity` per condition. Level 1 contains Anaphylaxis, Ebola, Laryngospasm, possible NSTEMI/STEMI, pulmonary oedema (OAP); level 5 contains panic attack, URTI/viremia, chronic rhinosinusitis. So **1 = most severe**; the spec weight needs no reversal. Level counts are visible in the file.
- Patient file: initial evidence is always among the recorded evidences; 504 distinct evidence strings.

## Failures / fixes
- First smoke training run (`train --k 1 --epochs 1`) died with CUDA OOM: the validation pass pushed 13k patients through the net in one batch under the 2.5 GB cap. Fixed by chunking (2048). Re-run OK: 13 s/epoch, val top-1 0.80 after one epoch.

## Runs
1. `python -m neural_diagnosis.train --k 3 --epochs 10` (background): 132.5 s, 124.4 s, 119.1 s per network (GPU shared with another job). Final masked-val top-1: 0.842 (seed 1002). Log: `results/train_full.log`; checkpoints in `checkpoints/`, history in `checkpoints/meta.json`.
2. Smoke evaluation on a 1-epoch checkpoint with tiny caps (worked, output discarded) to check the pipeline.
3. `python -m neural_diagnosis.evaluate`: total 61.6 s (XGBoost 33 s; interview random 2 s, greedy 19 s for 2,116 calibration + 580 test patients each). Temperature T = 0.85. Log: `results/eval_full.log`.
4. `pytest tests/test_neural_diagnosis_core.py --noconftest`: 6 passed, 6 defined (conformal coverage, rare-class pooling, permutation invariance, padding invariance, masking, severity weight). `--noconftest` was used because `tests/conftest.py` trains the risk models on import-time fixtures.

## Round 2: fixes for the open problems (second session turn)
Commands: `train --split-seed 1 --seed-base 2000 --out checkpoints_split1`, same for split 2 (seed base 3000); `evaluate --split-seed s --ckpt ... --out results/diagnosis_results_split{s}.json` for s = 0,1,2; summary script writes `diagnosis_multi_split_summary.json`. `results/diagnosis_results.json` is a copy of split 0. pytest now run WITHOUT `--noconftest`: 8 passed, 8 defined (conftest imports fine; the earlier worry was unfounded).

1. Worst-disease coverage. Larger samples and intervals (see DEVIATIONS). First attempt at larger samples exposed the real cause on splits 1-2: Ebola/Bronchiolitis (<15 calibration patients, pooled threshold) had coverage 0.125 / 0.29 / 0.14. Pooling scores of other diseases does not protect a rare disease. Fix: add unused validation patients to calibration and list diseases with < 10 calibration patients always (only Bronchiolitis, every split).
   Result over 3 splits (mean +- sd): worst-disease coverage 0.77 +- 0.03 (random), 0.76 +- 0.01 (greedy); worst diseases differ by split (Pancreatic neoplasm, Inguinal hernia, Acute rhinosinusitis for random; asthma exacerbation, Guillain-Barre, NSTEMI/STEMI for greedy). Diseases whose 95% interval lies entirely below 0.90: 2.3 +- 2.1 (random), 1.7 +- 0.6 (greedy) out of 49. **Still not met:** worst-disease coverage is ~0.76, below 0.90, with n up to 40 per disease; the interview-state calibration (~140 patients/disease) does not remove it. Overall coverage 0.898 +- 0.016 / 0.900 +- 0.001.
   Cost: the always-listed Bronchiolitis raises mean list length (greedy 2.42 +- 0.08, was 1.50 with the pooled threshold; random 4.77) and the singleton rate is ~0.04 for greedy and 0.0 for random.
2. Overconfidence. Diagnosis: partly a misreading. Among patients who stopped at tau, top-1 is 0.97-0.98 and mean top probability 0.96-0.98, so the stopped cases are calibrated. The 0.60 (random) / 0.81 (greedy) top-1 after the interview is dominated by patients who hit the 30-question limit without reaching tau (greedy stops for 77%, random for 38%). Refitting T on interview states (random 0.9, greedy 1.5) did make the greedy posterior slightly less confident. Not fixed: a quarter of greedy patients are never resolved in 30 questions.
3. Empty lists. Top-1 added to empty sets. Before the fix: greedy interview empty-set rate 0.038 (split 0 earlier run), random 0.0. With the always-listed disease and the fix the final empty rates are 0. Note the earlier "all answers" mean length 0.91 is now 1.9, mostly the always-listed disease.
4. Variability. 3 splits/ensembles; neural top-1 (3/10/all): 0.822+-0.004 / 0.982+-0.001 / 0.995+-0.001; XGBoost 0.806 / 0.980 / 0.997+-0.0001; naive Bayes 0.785 / 0.972 / 0.985. Neural beats XGBoost at 3 and 10 answers by ~0.2-1.6 points (> 3 sd at 3 answers), XGBoost beats neural at all answers by ~0.2 points. Mix-shift check remains a quick resample (`extra`).
5. Tests: see above.

Superseded: the first-round results quoted below were from split 0 with 12 test patients per disease and are no longer in the JSON files.

## Results as measured (see `results/diagnosis_results.json`)
- Table (test split, 13,453 patients): neural top-1 0.826 / 0.981 / 0.996 at 3 / 10 / all answers; XGBoost 0.811 / 0.978 / 0.997; naive Bayes 0.791 / 0.970 / 0.985. XGBoost slightly beats the neural model at "all" answers (top-1 0.9972 vs 0.9960, Brier 0.0046 vs 0.0061). Neural wins at 3 and 10 answers, by small margins.
- Interview, tau 0.90: greedy EIG 11.6 questions, coverage 0.924, mean list length 2.19, singleton 0.53; random 21.3 questions, coverage 0.917, list length 3.95, singleton 0.32. Greedy stopped at tau for 82% of patients, random for 39%.

## Underperformed / caveats (stated plainly)
- **Worst-disease coverage under the interview is poor: 0.58 for both policies** (Acute laryngitis for random, Acute otitis media for greedy). 13 diseases (random) and 10 (greedy) are below 0.90. With about 12 test patients per disease this is noisy, but it is not "all diseases covered": class-conditional coverage is only guaranteed in expectation and the calibration used ~43 patients per disease.
- Interview posterior is overconfident for the visited states: only 82% of greedy runs stop at tau=0.90, but top-1 after the interview is 0.72 (class-balanced sample). The model is temperature-fitted on random masks, not on interview states.
- Fixed-state sets: coverage 0.906 (3 answers) and 0.902 (all answers), but worst disease 0.79 (Whooping cough) with 3 answers and 0.85 (bronchospasm) with all answers; with all answers the mean list length is 0.91, meaning ~10% of lists are empty (class-conditional sets with very peaked probabilities).
- Hyperparameters untuned, one seed set, no confidence intervals on any table entry; table metrics are on one test split.
- The encoder is not guaranteed order-invariant with dropout on; the test checks eval mode.
- Mix-shift check results are in `extra` of the JSON; only a quick resample.
