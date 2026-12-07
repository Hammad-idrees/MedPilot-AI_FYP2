# RUNLOG (2026-12-05)

Environment: ai-engine/.venv Python 3.12, torch 2.14.1+cu126 (CPU used, 4 threads), xgboost 3.4.1, scikit-learn 1.9.1. `pytest` was missing and was installed with `python -m pip install pytest`.

## Commands
```
python -m pytest tests/test_neural_risk_model.py tests/test_neural_risk_conformal.py -q   # 10 passed
python -m neural_risk.run 10 10                                                            # writes results/risk_results.json
```
Splits: train 9316 / validation 2223 (2011-2014, split by PSU cluster) / test 11268 (2015-2018). Rows per head used in metrics: diabetes 11260, heart 10675, kidney 10521.

## Run 1 (FAILED to be calibrated; kept as `risk_results_run1_undertrained.json`)
First settings: output-weight initialisation sd 0.3, lr 5e-3, max 150 epochs, patience 20. The neural model ran all 150 epochs, still improving, and was badly over-dispersed *even on the training data*: test AUROC 0.827/0.786/0.759 (diabetes/heart/kidney), calibration slope 0.55/0.34/0.53, intercept -0.58/-1.12/-0.40, all clearly worse than XGBoost and logistic. Diagnosis: initial logits were far too spread (sum of 16 features x 8 embedding dims) and training had not undone it. Run time 137 s.

Fix (the only changes made after seeing results): output-weight init sd 0.05, lr 1e-2, max 400 epochs, patience 40 (stopped at 310). No other tuning, one seed. This choice was made after looking at *test-period* diagnostics from run 1 (train/val/test calibration slopes were printed), so the final settings are not strictly blind to the test set, although only the init scale/learning schedule were changed and no test metric was optimised.

## Run 2 (SUPERSEDED by run 3; kept as `risk_results_run2_before_fixes.json`)
Timings: neural training 17.1 s (310 epochs), XGBoost+logistic 0.9 s, whole pipeline 62 s wall-clock (including 200 Rao-Wu replicates x 9 model/head pairs and the audit).

Test-period, survey-weighted (AUROC [95% Rao-Wu CI], slope, intercept, Brier, Asian AUROC):
| model | head | AUROC | slope | intercept | Brier | AUROC Asian |
|---|---|---|---|---|---|---|
| neural | diabetes | 0.848 [0.835, 0.861] | 1.005 | 0.293 | 0.078 | 0.856 |
| neural | heart | 0.837 [0.821, 0.855] | 0.885 | -0.157 | 0.054 | 0.882 |
| neural | kidney | 0.772 [0.754, 0.786] | 0.992 | 0.072 | 0.100 | 0.750 |
| xgboost | diabetes | 0.858 [0.846, 0.871] | 0.956 | 0.073 | 0.076 | 0.859 |
| xgboost | heart | 0.842 [0.828, 0.858] | 1.049 | 0.198 | 0.053 | 0.888 |
| xgboost | kidney | 0.793 [0.776, 0.810] | 1.047 | -0.061 | 0.097 | 0.780 |
| logistic | diabetes | 0.841 [0.829, 0.855] | 0.999 | 0.140 | 0.078 | 0.855 |
| logistic | heart | 0.844 [0.830, 0.860] | 0.956 | 0.022 | 0.053 | 0.882 |
| logistic | kidney | 0.764 [0.748, 0.778] | 1.004 | -0.147 | 0.102 | 0.746 |

Reading: the neural model does **not** beat the baselines; it is below XGBoost on all three heads (kidney by 0.02, intervals overlap) and about level with logistic (above on diabetes and kidney, slightly below on heart). The point of the model is the built-in monotonicity and leakage masks, not accuracy. Differences are within or near the overlapping CIs; no significance test was run.

Transport audit (neural, alpha = 0.10, nominal coverage 90%):
| shift | head | n | set coverage | after weighted conformal | after recalibration (oracle, half-B) | 90% interval for mean predicted risk | observed prevalence | covers? |
|---|---|---|---|---|---|---|---|---|
| time | diabetes | 11260 | 0.913 | 0.925 | 0.921 | [0.086, 0.094] | 0.110 | no |
| time | heart | 10675 | 0.903 | 0.922 | 0.920 | [0.058, 0.064] | 0.064 | no (just) |
| time | kidney | 10521 | 0.911 | 0.915 | 0.912 | [0.130, 0.140] | 0.143 | no |
| subgroup (Asian, 2015-18) | diabetes | 1476 | 0.902 | 0.893 | 0.909 | [0.054, 0.066] | 0.112 | no |
| subgroup | heart | 1399 | 0.947 | 0.925 | 0.909 | [0.039, 0.050] | 0.031 | no |
| subgroup | kidney | 1350 | 0.920 | 0.919 | 0.904 | [0.122, 0.142] | 0.127 | yes |

Reading, plainly:
- Set coverage stays at or above 90% in every cell. A likely reason (set sizes were NOT measured, so this is unverified) is that the binary sets are loose: with weak heads many sets would be {0,1}, which makes high coverage cheap. Coverage was not broken by either shift; the audit does not show conformal failing.
- The bootstrap interval for mean predicted risk missed the observed prevalence in 5 of 6 cells: the model under-predicts risk in the later period for diabetes (0.090 vs 0.110) and kidney, and in Asian adults for diabetes (0.060 vs 0.112) and heart (0.045 vs 0.031, over-predicts). The intervals are narrow because they only reflect sampling noise of the predictions.
- Weighted conformal changed coverage by +0.4 to +1.9 points in the time shift, and by -0.1 to -2.2 points for the subgroup shift; it is not a clear improvement. Density-ratio clipping affected <= 0.4% of target rows. No infinite quantiles occurred.
- Recalibration needs labelled target data; its half-B coverage is 0.904-0.921, similar to the others.

## Other notes / open problems
- The "heart, Asian" cell has 1399 rows with about 3% weighted prevalence (few events), so Asian-subgroup heart AUROC and coverage are noisy.
- Single seed; neural vs XGBoost gaps may move with seeds. No ablation of monotone constraints was run, so the cost (or benefit) of the constraints is not measured.
- Subgroup shift is confounded with the time shift (Asian adults in the test years only).
- The creatinine assay change between 2015-16 and 2017-18 (see `risk_engine/nhanes.py` CREATININE_ASSAY_NOTE) is inside the test period; not corrected.
- The JSON has extra fields beyond the requested ones (CIs for slope/intercept/Brier/Asian AUROC and for coverage, conformal quantiles, density-ratio ranges).

## Run 3 (final, `risk_results.json`) - fixes for the open problems of run 2
Changes: (1) the neural configuration is now **selected on the validation fold only** from a 4-point grid (init sd {0.3, 0.05} x lr {5e-3, 1e-2}, 400 epochs, patience 40; one seed); the grid and validation losses are in `scalars.neural_fit.selection_grid`. Chosen: init 0.3, lr 1e-2 (val loss 0.6899 vs 0.6909 / 0.6930 / 0.6970). Note this is the run-1 init with a longer schedule, so the run-1 failure was mainly the 150-epoch cap, not the init alone. The earlier exposure to test diagnostics cannot be undone, but the final choice no longer depends on any test number. (2) The density ratio is **cross-fitted** (2-fold; each row is scored by a classifier that did not see it). (3) Set-size statistics and target event counts are now reported. (4) The subgroup shift is now pure: calibrate on non-Asian 2015-18 adults, target Asian 2015-18 adults (same period). The old confounded version is kept as `subgroup_plus_time`. Total run about 1.5 minutes; 10 tests passed again.

Neural test metrics (changed slightly because a different config was selected): AUROC diabetes 0.848 [0.834, 0.860], heart 0.833 [0.816, 0.850], kidney 0.772 [0.755, 0.787]; slopes 1.07 / 0.81 / 0.99; intercepts 0.23 / -0.40 / -0.01; Brier 0.078 / 0.055 / 0.100; Asian AUROC 0.856 / 0.881 / 0.754. XGBoost and logistic rows are unchanged from run 2 (XGBoost 0.858 / 0.842 / 0.793). The neural heart head is now less well calibrated (slope 0.81) than in run 2 (0.89): the selection by validation loss does not guarantee test calibration.

Transport (neural, alpha 0.10; n_cal = calibration rows, events = target positives):
| shift | head | n_cal | n_target (events) | set cov | after weighted conf. | after recal (oracle) | share of {0,1} sets (plain) | interval covers prevalence? |
|---|---|---|---|---|---|---|---|---|
| time | diabetes | 2220 | 11260 (1647) | 0.911 | 0.926 | 0.921 | 0.05 | no ([0.098, 0.106] vs 0.110) |
| time | heart | 2081 | 10675 (838) | 0.906 | 0.923 | 0.921 | 0.00 | yes |
| time | kidney | 2073 | 10521 (1951) | 0.915 | 0.918 | 0.913 | 0.16 | yes |
| subgroup (pure) | diabetes | 9784 | 1476 (184) | 0.910 | 0.888 | 0.910 | 0.03 | no ([0.062, 0.075] vs 0.112) |
| subgroup | heart | 9276 | 1399 (51) | 0.964 | 0.925 | 0.909 | 0.00 | no ([0.044, 0.058] vs 0.031) |
| subgroup | kidney | 9171 | 1350 (175) | 0.916 | 0.919 | 0.904 | 0.11 | yes |
| subgroup_plus_time | diabetes | 2220 | 1476 | 0.901 | 0.891 | 0.910 | 0.02 | no |
| subgroup_plus_time | heart | 2081 | 1399 | 0.946 | 0.925 | 0.909 | 0.00 | no |
| subgroup_plus_time | kidney | 2073 | 1350 | 0.916 | 0.916 | 0.904 | 0.11 | yes |

Corrections to run-2 statements: (a) my guess that set coverage was flattered by loose sets is **not supported**: at most 16% of sets are {0,1} (kidney) and none for heart; coverage near 90% therefore reflects mostly singleton or empty sets (empty-set shares are in the JSON). (b) Interval coverage is now 3 of 6 pure cells (it was 1 of 6): the conclusion "intervals usually miss" is configuration dependent and should not be over-read. (c) Weighted conformal still gives no consistent gain (+0.3 to +1.5 points in time shift, -2.2 to +0.3 points for the pure subgroup shift; coverage for subgroup diabetes drops to 0.888, below nominal). Cross-fitted density ratios clipped on <= 0.7% of target rows; no infinite quantiles.

Still open: heart events in the Asian subgroup are only 51 (noisy; no repair possible with this data); median-only imputation with no missingness indicators (not changed, see DEVIATIONS); single seed; no constraint ablation; recalibration repair needs target labels; the 2017-18 creatinine assay change is unaddressed.

## Run 4: seeds and sensitivity variants (`variants/<name>/seed<k>/risk_results.json`, fixed config init 0.3, lr 1e-2, no grid)
Driver: `NR_FIXED_CONFIG=1`; env switches `NR_SEED`, `NR_NO_MONOTONE`, `NR_MISS_IND`, `NR_BRIDGE_CREAT` (default off, so headline results are unaffected). A first launch of the driver was killed silently when its parent shell exited; it was relaunched and all 14 runs completed. Seed changes only the neural initialisation/batch order (data split, XGBoost and logistic are fixed, so their rows do not vary). Mean ± sd (n=5 for base, n=3 for variants) of test AUROC / calibration slope:

| variant | n | diabetes AUROC | heart AUROC | kidney AUROC | slopes (d/h/k) |
|---|---|---|---|---|---|
| base (constrained) | 5 | 0.847±0.001 | 0.833±0.004 | 0.769±0.002 | 0.98 / 0.84 / 0.96 |
| no monotone constraints | 3 | 0.854±0.001 | 0.836±0.010 | 0.778±0.002 | 1.05 / 0.90 / 0.94 |
| + fastingGlucose-missing indicator | 3 | 0.846±0.002 | 0.831±0.006 | 0.769±0.004 | 0.92 / 0.80 / 0.97 |
| creatinine bridged (2017-18) | 3 | 0.847±0.001 | 0.835±0.002 | 0.767±0.003 | 0.98 / 0.84 / 0.93 |
| XGBoost (fixed) | - | 0.858 | 0.842 | 0.793 | 0.96 / 1.05 / 1.05 |
| logistic (fixed) | - | 0.841 | 0.844 | 0.764 | 1.00 / 0.96 / 1.00 |

Findings, plainly:
- **Seed variation is small** (AUROC sd <= 0.004), so the gaps to XGBoost (0.009 / 0.009 / 0.024) are larger than seed noise on this split. The neural model is consistently below XGBoost. Seeds do not capture split or sampling variability (the Rao-Wu CIs do that).
- **Constraint ablation:** removing the monotone constraints raises AUROC by about 0.003-0.009 (diabetes +0.007, heart +0.003, kidney +0.009), i.e. the constraints cost a little accuracy; with n=3 runs and a single data split this is indicative only. Even unconstrained, the neural model stays below XGBoost.
- **Missingness indicator:** no gain (AUROC -0.001 to -0.002; heart slope 0.80). Median-only imputation does not look like the bottleneck for this model.
- **Creatinine bridging:** effect on the neural and baseline kidney AUROC is within about 0.002 (neural 0.769 -> 0.767, XGBoost 0.793 -> 0.791, logistic 0.764 -> 0.763). Bridging was applied to creatinine before both the kidney label and the features. This assay change therefore does not change any conclusion here.
- **Transport conclusions are stable across seeds and variants:** set coverage 0.90-0.92 (time), 0.91-0.96 (subgroup); weighted conformal +0.2 to +1.5 points under time shift but about -2.8 to -3.3 points below plain coverage for the pure subgroup shift (diabetes 0.886, heart 0.929 vs 0.962); the bootstrap interval for mean predicted risk covered the prevalence in only 1/5 (diabetes, heart) and 3/5 (kidney) base seeds under time shift, 0/5, 0/5, 4/5 under subgroup shift. So the "interval covers" result is seed-dependent for the kidney cells and should be reported as a rate, not a single boolean.
- Still not addressable: only 51 Asian heart events (no data to add); single data split (the validation fold is fixed at seed 0); no ablation of the leakage masks.

## Run 5: validation-split variation and leakage-mask ablation
Switches added: `NR_SPLIT_SEED` (which PSU clusters form the validation fold; seed also used for the neural seed in `split_seeds`), `NR_NO_LEAK=1` (no exclusions at all). Fixed config (init 0.3, lr 1e-2). `split_seeds` = splits 0-4 (split 0 is `variants/base/seed0`). Mean ± sd over splits of test AUROC; slope is the mean:

| | diabetes AUROC | heart AUROC | kidney AUROC | slopes d/h/k |
|---|---|---|---|---|
| neural, 5 validation splits | 0.840±0.009 | 0.823±0.016 | 0.759±0.014 | 0.93 / 0.71 / 0.95 |
| XGBoost, 5 splits | 0.858±0.000 | 0.841±0.001 | 0.794±0.001 | 0.97 / 0.98 / 1.02 |
| logistic, 5 splits | 0.839±0.002 | 0.843±0.001 | 0.764±0.001 | 0.96 / 0.97 / 1.01 |
| neural, NO leakage control (3 seeds) | 0.939±0.001 | 0.837±0.009 | 0.998±0.001 | 0.94 / 0.84 / 1.16 |
| XGBoost, NO leakage control | 0.943 | 0.842 | 1.000 | 1.00 / 1.05 / 2.12 |
| logistic, NO leakage control | 0.934 | 0.844 | 0.983 | 1.12 / 0.96 / 1.13 |

Findings, plainly:
- **The headline split (0) is on the favourable side for the neural model.** Across 5 validation splits the neural AUROC is lower and much more variable than across seeds (heart 0.823±0.016, kidney 0.759±0.014; mean heart slope 0.71, i.e. clearly overconfident on some splits), because early stopping and training data depend on the split. The baselines barely move. So the neural model is **below XGBoost by about 0.018 / 0.018 / 0.035** on average and about level with logistic (diabetes +0.001, heart -0.020, kidney -0.005). The headline `risk_results.json` (split 0) overstates the neural model relative to this average; the report should quote the 5-split means or both.
- **Leakage ablation:** without the exclusions diabetes AUROC rises by about 0.10 (0.84 -> 0.94) and kidney from about 0.77 to 0.998 (essentially reading the label from creatinine/ACR), for all three model types, confirming the exclusions matter and that the masked numbers are the honest ones. Heart is unchanged (nothing to exclude). XGBoost without the mask has kidney slope 2.12 (extreme overconfidence from near-separation).
- **Transport conclusions unchanged across splits:** set coverage 0.91-0.92 (time) and 0.91-0.96 (subgroup); weighted conformal again 3 points below plain for the pure-subgroup diabetes/heart cells (0.886 / 0.930 vs 0.909 / 0.961); interval-covers rate 1-2 of 5 splits except kidney-subgroup 2/5 and diabetes-subgroup 0/5.
- **Asian heart events (51):** the number of target events does not depend on the split (test set is fixed), so varying the split cannot help. No more data exists in this CSV. The cell is now flagged `underpowered_under_100_events` in the JSON of every run from this point on (new runs only; the headline JSON from run 3 does not have the flag), and the figures for it, and for the Asian diabetes and kidney cells (184 and 175 events), should be read as rough. This limit is **not fixed**, only labelled.


## Run 6: full-spec build (2026-12-06; `results/full/`, code `ensemble.py run_full.py baselines_full.py metrics_full.py labelshift.py pima.py export_full.py`)
Environment: RTX 3050 Laptop 6 GB (CUDA, torch 2.14.1+cu126), 5-member ensemble, 200-replicate Rao-Wu refit bootstrap. Commands:
```
python -m neural_risk.run_full                      # headline: grid, ensemble, refits, transport, label shift, Pima  -> results/full/risk_results_full.json
NR_LIGHT=1 NR_OUT=results/full/variants/<name> [NR_NO_MONOTONE=1|NR_MISS_IND=1|NR_BRIDGE_CREAT=1|NR_NO_LEAK=1|NR_SPLIT_SEED=k] python -m neural_risk.run_full   # 9 sweeps
python -m neural_risk.export_full                   # artifacts regenerated (validation loss 0.6659 vs 0.6899 for the quick artifact)
pytest tests/test_neural_risk_*.py                  # 40 passed (10 quick + 11 new ensemble/ECE/label-shift tests + 19 api)
```
**Failure / weak result 1 (first full run, kept as `results/full_cap400/`):** the first headline run capped training at 400 epochs; 34 of its 36 grid configs still had a member whose best epoch was >= 390. A check with the cap lifted (1500) gave validation loss 0.680 -> 0.667 and kidney AUROC 0.777 -> 0.787, so the capped numbers (0.853 / 0.843 / 0.777) understated the ensemble. I noticed this only after the run, then raised the cap to 1500, dropped lr 5e-3 from the grid (36 -> 18 configs) to keep the rerun affordable, and reran everything. All numbers below and in COMPARISON_VS_QUICK.md are from the rerun. The cap400 JSONs are not used anywhere else.
**Config selection:** 18 configs x 3 selection seeds (100-102, not reused), validation loss only. Chosen hidden 8, init 0.3, lr 1e-2, weight decay 1e-5 (val loss 0.6805); hidden 16/32 and larger weight decay were worse (0.681-0.727). Final ensemble seeds 0-4 stopped by patience (best epochs 816-934 of 975 run), ensemble validation loss 0.6659 vs members 0.6659-0.6698.
**Timing:** config selection 1970 s, final ensemble 192 s, XGBoost+logistic 5 s, baseline refits (200 x 4 families) 158 s, transport + label shift + Pima 22 s. The 1000-network neural refit stage logged 46159 s wall clock (12.8 h) but the log timestamps jump from 02:25 to 15:20, which is almost certainly the laptop sleeping; true compute time was NOT measured for this stage (the capped 400-epoch version took 1060 s for the same 1000 networks, and the uncapped one trains about 2.4x as many epochs, so roughly 45 min is plausible but unverified). Light sweep runs take about 2-4 min each.
**Results vs the quick run:** see `results/full/COMPARISON_VS_QUICK.md`. Headline neural AUROC 0.848/0.833/0.772 -> 0.859/0.841/0.787 (d/h/k); 5-split mean 0.840/0.823/0.759 -> 0.852/0.842/0.777 with sd 0.009/0.016/0.014 -> 0.004/0.003/0.006; heart slope 0.81 (0.71 over 5 splits) -> 0.90 (0.90). Still below XGBoost on kidney (0.787 vs 0.793; 0.777 vs 0.794 over 5 splits) and on diabetes for the 5-split mean (0.852 vs 0.858); heart slope CI [0.73, 0.96] excludes 1.
**Other weak results, as measured:** (a) weighted conformal is again not a consistent gain (subgroup diabetes 0.888, heart 0.930 vs plain 0.914 / 0.965; time shift +0.1 to +2.0 points). (b) The prevalence interval covers in 3/6 cells for the neural model but 0/6 for XGBoost and logistic. (c) Label-free prior estimates (Saerens EM, soft BBSE) are badly biased high for these weak, rare-event scores: with NO shift (two halves of 2015-18) heart 0.072 -> EM 0.159, kidney 0.151 -> 0.227, diabetes 0.118 -> 0.163; the EM code recovers the prior when the posteriors are exact (unit test and a val-reweighting check), so this is estimator variance and shift, not a bug. Correcting probabilities with these estimates worsens ECE (diabetes natural time shift 0.010 -> 0.063); with the true prior it is 0.019. Class-weighted conformal with the true prior restores coverage under a 4x disease-mix shift (0.74/0.76/0.71 -> 0.94/0.91/0.90). (d) Pima-to-NHANES: AUROC 0.762, slope 0.71, ECE 0.32, mean predicted 0.42 vs 0.10 observed; EM/BBSE estimates 0.62/0.69 vs 0.10 true (not a pure label shift). (e) Constraint ablation: removing monotonicity changes AUROC by -0.002 (diabetes), +0.008 (heart), -0.004 (kidney), so the quick run's finding that constraints cost accuracy is reproduced only for heart. A fastingGlucose-missing indicator lowers diabetes/kidney AUROC (-0.006 / -0.008). Creatinine bridging: no effect. No leakage control: diabetes 0.942, kidney 0.999 (kidney slope 1.30).
**Limits of this run:** the bootstrap refits keep the validation fold fixed (early stopping and conformal calibration are not resampled); the sweeps reuse the config selected on split 0; the cross-check baseline is the deployed model family refit on 2011-14 with the neural head's labels (not the deployed joblib models, which saw 2015-18); ECE uses 10 equal-weight-mass bins; the Asian heart cell has 51 target events; the headline split 0 is still slightly favourable (diabetes 0.859 vs split mean 0.852).
