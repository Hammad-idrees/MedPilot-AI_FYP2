"""Disease-mix (label) shift: prior estimation (Saerens EM), probability correction and class-reweighted conformal.

Label shift = P(y) changes, P(x|y) does not. Source probabilities are first recalibrated on the source validation fold
(intercept+slope), as EM assumes calibrated posteriors. The target prior is estimated WITHOUT target labels (EM on the
survey-weighted target scores) and also given as an oracle for comparison. Conformal: the score function stays fixed and the
calibration quantile is reweighted by w(y) = pi_t(y)/pi_s(y) (Podkopaev and Ramdas 2021); for an unlabelled test point the
weight is the expectation of w(y) under the corrected posterior.
"""
from __future__ import annotations

import numpy as np

from .evaluate import calibration, interval, logit_of
from .metrics_full import wece, wlogloss
from .transport import conformal_quantile, covered, true_class_scores, weighted_conformal_quantiles


def sigmoid(z):
    return 1 / (1 + np.exp(-z))


def recalibrator(y_src, p_src, w_src):
    slope, intercept = calibration(y_src, p_src, w_src)
    return lambda p: sigmoid(intercept + slope * logit_of(p))


def prior_adjust(p: np.ndarray, pi_s: float, pi_t: float) -> np.ndarray:
    return sigmoid(logit_of(p) + np.log(pi_t / (1 - pi_t)) - np.log(pi_s / (1 - pi_s)))


def em_prior(p: np.ndarray, w: np.ndarray, pi_s: float, iters: int = 500, tol: float = 1e-8) -> float:
    pi = pi_s
    for _ in range(iters):
        new = float(np.average(prior_adjust(p, pi_s, pi), weights=w))
        if abs(new - pi) < tol:
            return new
        pi = new
    return pi


def bbse_prior(cal_y: np.ndarray, cal_p: np.ndarray, cal_w: np.ndarray, tgt_p: np.ndarray, tgt_w: np.ndarray) -> float:
    """Soft black-box shift estimate (Lipton et al. 2018): mean target score = pi*m1 + (1-pi)*m0 with m_y the source class-conditional
    mean score, solved for pi and clipped to [0.001, 0.999]."""
    m1 = float(np.average(cal_p[cal_y == 1], weights=cal_w[cal_y == 1]))
    m0 = float(np.average(cal_p[cal_y == 0], weights=cal_w[cal_y == 0]))
    return float(np.clip((np.average(tgt_p, weights=tgt_w) - m0) / (m1 - m0), 1e-3, 0.999))


def mix_weights(y: np.ndarray, w: np.ndarray, target_prev: float) -> np.ndarray:
    """Survey weights re-scaled by class so the weighted prevalence equals target_prev (pure label shift)."""
    obs = float(np.average(y, weights=w))
    return w * np.where(y == 1, target_prev / obs, (1 - target_prev) / (1 - obs))


def _cov(flags, w, mults):
    return float(np.average(flags, weights=w)), interval(np.array([np.average(flags, weights=w * m) for m in mults]))


def label_shift_audit(*, cal_y, cal_p, cal_w, tgt_y, tgt_p, tgt_w, mults, alpha: float = 0.10) -> dict:
    """One head, one target population (weights `tgt_w` define its disease mix). `tgt_w` and `mults` are for labelled rows."""
    recal = recalibrator(cal_y, cal_p, cal_w)
    pi_s = float(np.average(cal_y, weights=cal_w))
    pt = recal(tgt_p)
    pi_true = float(np.average(tgt_y, weights=tgt_w))
    pi_em = em_prior(pt, tgt_w, pi_s)
    pi_bbse = bbse_prior(cal_y, recal(cal_p), cal_w, pt, tgt_w)
    out = {"source_prevalence": pi_s, "target_prevalence_true": pi_true, "target_prevalence_em_estimate": pi_em,
           "target_prevalence_bbse_estimate": pi_bbse,
           "em_abs_error": abs(pi_em - pi_true), "bbse_abs_error": abs(pi_bbse - pi_true), "mean_score_abs_error": abs(float(np.average(pt, weights=tgt_w)) - pi_true), "shift_ratio_true": pi_true / pi_s}

    def prob_metrics(p):
        slope, intercept = calibration(tgt_y, p, tgt_w)
        return {"brier": float(np.average((p - tgt_y) ** 2, weights=tgt_w)), "ece": wece(tgt_y, p, tgt_w),
                "logloss": wlogloss(tgt_y, p, tgt_w), "calibration_slope": slope, "calibration_intercept": intercept,
                "mean_predicted": float(np.average(p, weights=tgt_w))}

    out["probabilities_uncorrected"] = prob_metrics(pt)
    out["probabilities_corrected_em"] = prob_metrics(prior_adjust(pt, pi_s, pi_em))
    out["probabilities_corrected_bbse"] = prob_metrics(prior_adjust(pt, pi_s, pi_bbse))
    out["probabilities_corrected_oracle"] = prob_metrics(prior_adjust(pt, pi_s, pi_true))

    cal_scores = true_class_scores(cal_y, cal_p)
    q = conformal_quantile(cal_scores, alpha)
    flags = covered(tgt_y, tgt_p, q)
    out["set_coverage_plain"], out["set_coverage_plain_ci95"] = _cov(flags, tgt_w, mults)
    out["coverage_by_class_plain"] = {"present": float(np.average(flags[tgt_y == 1], weights=tgt_w[tgt_y == 1])),
                                      "absent": float(np.average(flags[tgt_y == 0], weights=tgt_w[tgt_y == 0]))}
    for name, pi_t in (("em", pi_em), ("bbse", pi_bbse), ("oracle", pi_true)):
        w1, w0 = pi_t / pi_s, (1 - pi_t) / (1 - pi_s)
        cal_ratio = np.where(cal_y == 1, w1, w0)
        post = prior_adjust(pt, pi_s, pi_t)
        test_ratio = post * w1 + (1 - post) * w0
        wq = weighted_conformal_quantiles(cal_scores, cal_ratio, test_ratio, alpha)
        cov, ci = _cov(covered(tgt_y, tgt_p, wq), tgt_w, mults)
        out[f"set_coverage_label_shift_{name}"], out[f"set_coverage_label_shift_{name}_ci95"] = cov, ci
        out[f"n_infinite_quantiles_{name}"] = int(np.isinf(wq).sum())
    return out
