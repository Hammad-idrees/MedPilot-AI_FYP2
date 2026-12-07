# Full-spec neural risk model vs the quick run (measured, NHANES 2011-14 train, 2015-18 test, survey-weighted)

Source files: `risk_results_full.json` (headline), `variants/*/risk_results_full.json` (sweeps), `../risk_results.json` (quick run 3),
RUNLOG run 5 (quick 5-split numbers), `../../full_cap400/` is an earlier full run truncated at 400 epochs (kept for the record).
"Full" = ensemble of 5 monotone additive networks (mean probability), hidden 8, init 0.3, lr 1e-2, weight decay 1e-5, up to 1500 epochs.

## Headline split (validation split 0)
| | quick (1 net) | full (5-net ensemble) | XGBoost | logistic | cross-check family |
|---|---|---|---|---|---|
| AUROC diabetes | 0.848 | **0.859** [0.842, 0.869] refit CI | 0.858 | 0.841 | 0.819 |
| AUROC heart | 0.833 | **0.841** [0.817, 0.853] | 0.842 | 0.844 | 0.836 |
| AUROC kidney | 0.772 | **0.787** [0.764, 0.801] | 0.793 | 0.764 | 0.780 |
| calibration slope d/h/k | 1.07 / 0.81 / 0.99 | 0.95 / 0.90 / 0.98 | 0.96 / 1.05 / 1.05 | 1.00 / 0.96 / 1.00 | 0.95 / 1.03 / 1.06 |
| ECE d/h/k | not computed | 0.0075 / 0.0110 / 0.0123 | 0.0104 / 0.0099 / 0.0159 | 0.0150 / 0.0077 / 0.0241 | 0.0081 / 0.0067 / 0.0137 |
| Brier d/h/k | 0.078 / 0.055 / 0.100 | 0.0751 / 0.0532 / 0.0972 | 0.0755 / 0.0533 / 0.0969 | 0.0783 / 0.0528 / 0.1016 | 0.0823 / 0.0528 / 0.0994 |
| AUROC Asian d/h/k | 0.856 / 0.881 / 0.754 | 0.865 / 0.891 / 0.774 | 0.859 / 0.888 / 0.780 | 0.855 / 0.882 / 0.746 | 0.848 / 0.872 / 0.757 |

The refit intervals include training-sample variability (Rao-Wu multipliers on the training PSUs, 200 refits of the whole ensemble = 1000 networks)
plus test-sample variability. They are wider than test-only intervals (diabetes AUROC [0.842, 0.869] vs [0.845, 0.871]; heart slope [0.73, 0.96] refit).
The heart slope interval excludes 1: the heart head is still mildly over-confident (0.90).

## Sensitivity to the validation split (5 splits; the quick model was the unstable part)
| AUROC mean ± sd (slope mean, min) | diabetes | heart | kidney |
|---|---|---|---|
| quick neural (run 5) | 0.840 ± 0.009 (0.93) | 0.823 ± 0.016 (0.71) | 0.759 ± 0.014 (0.95) |
| **full neural** | 0.852 ± 0.004 (0.97, min 0.94) | 0.842 ± 0.003 (0.90, min 0.87) | 0.777 ± 0.006 (1.00, min 0.98) |
| XGBoost | 0.858 ± 0.000 | 0.841 ± 0.001 | 0.794 ± 0.001 |
| logistic | 0.839 ± 0.002 | 0.843 ± 0.001 | 0.764 ± 0.001 |
| cross-check family | 0.817 ± 0.001 | 0.836 ± 0.000 | 0.783 ± 0.002 |

The ensemble removes most of the split instability. The headline split 0 is still on the favourable side (0.859 vs split mean 0.852 for diabetes).
On the 5-split mean the neural model is below XGBoost by 0.006 (diabetes) and 0.017 (kidney), level on heart (+0.001), above logistic on diabetes (+0.013) and kidney (+0.013), level on heart (-0.001).
Per-seed (ensemble members, headline split) AUROC sd is 0.0004 / 0.0024 / 0.0005; the ensemble is 0.001-0.002 above the mean member.

## Sensitivity variants (ensemble each; AUROC d/h/k, slope d/h/k)
| variant | neural AUROC | slopes | note |
|---|---|---|---|
| base | 0.859 / 0.841 / 0.787 | 0.95 / 0.90 / 0.98 | |
| no monotone constraints | 0.857 / 0.849 / 0.783 | 0.97 / 0.91 / 0.98 | constraints cost nothing consistent here: -0.002 diabetes, +0.008 heart (cost), -0.004 kidney (benefit) |
| + fastingGlucose-missing indicator | 0.853 / 0.843 / 0.779 | 0.98 / 0.88 / 0.98 | worse on diabetes and kidney (-0.006, -0.008) |
| creatinine bridged (2017-18) | 0.859 / 0.841 / 0.786 | 0.95 / 0.90 / 0.97 | no effect (<= 0.001) |
| NO leakage control | 0.942 / 0.843 / 0.999 | 0.99 / 0.91 / 1.30 | diabetes +0.08, kidney +0.21: the exclusions matter; XGBoost 0.943 / 0.842 / 1.000 |

## Transport audit (neural, alpha 0.10; same cells as the quick run)
| cell | quick set cov | full set cov | quick weighted | full weighted | full after recal (oracle) | interval covers prevalence (quick -> full) |
|---|---|---|---|---|---|---|
| time diabetes | 0.911 | 0.916 | 0.926 | 0.927 | 0.923 | no -> yes |
| time heart | 0.906 | 0.905 | 0.923 | 0.925 | 0.922 | yes -> no |
| time kidney | 0.915 | 0.913 | 0.918 | 0.916 | 0.912 | yes -> yes |
| subgroup diabetes (184 events) | 0.910 | 0.914 | 0.888 | 0.888 | 0.907 | no -> no |
| subgroup heart (51 events) | 0.964 | 0.965 | 0.925 | 0.930 | 0.907 | no -> no |
| subgroup kidney (175 events) | 0.916 | 0.912 | 0.919 | 0.910 | 0.903 | yes -> yes |

Interval for mean predicted risk covers observed prevalence in 3 of 6 cells for the neural model, in 0 of 6 for XGBoost and 0 of 6 for logistic
(a consequence of narrow intervals and small biases, not evidence the neural model is better). Weighted conformal still does not help consistently
(subgroup diabetes 0.888, below nominal). Coverage by plain split conformal is ~0.90-0.92 in all time cells; nothing broke under the time shift.

## New analyses (not in the quick run)
**Disease-mix shift** (class-reweighted target, neural; `table_label_shift` in the JSON). Plain conformal coverage falls with the prevalence
(diabetes 0.916 natural -> 0.736 at 4x prevalence; heart 0.762; kidney 0.708). Class-weighted (label-shift) conformal using the TRUE target prior restores 0.936 / 0.906 / 0.901.
Using a LABEL-FREE prior estimate instead (EM or soft BBSE), coverage is 0.94 / 0.92 / 0.90 at 4x, but the estimates are biased high even with no shift at all
(pure half-split, natural mix: heart true 0.072 -> EM 0.159; kidney 0.151 -> 0.227; diabetes 0.118 -> 0.163), so over-coverage (0.95-0.96) in the natural cells and probability
correction with the estimated prior makes calibration WORSE (ECE diabetes 0.010 -> 0.063 on the natural time shift; with the true prior it is 0.019). The
correction only helps when the prior is known or the shift is large (ECE at 4x: 0.194 -> 0.066 EM, 0.033 oracle).
**Pima-to-NHANES diabetes** (inputs age, BMI, diastolic BP only; 5-member ensemble; NHANES women 21+, 5495 rows, 747 events): AUROC 0.762 [0.738, 0.783], calibration slope 0.71,
intercept -2.22, ECE 0.32, Brier 0.216; mean predicted risk 0.42 vs observed 0.10 (Pima prevalence 0.34). Set coverage 0.875, weighted conformal 0.901, recalibrated (oracle) 0.928.
Label-shift estimators fail here (EM 0.62, soft BBSE 0.69 vs true 0.10) because Pima to NHANES is not a pure prior shift (population, measurement and label definition all differ).

## What is not better
Kidney is still 0.006 (headline) / 0.017 (5-split mean) below XGBoost; the neural model's heart slope is 0.90 with a CI excluding 1; weighted conformal and the label-free
label-shift correction are not reliable improvements; the Asian heart cell has 51 events; the Pima transport is poor (as expected).
