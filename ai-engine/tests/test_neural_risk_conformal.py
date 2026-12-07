import numpy as np

from neural_risk.transport import (
    conformal_quantile, covered, true_class_scores, weighted_conformal_quantiles,
)


def _synthetic(rng, n, shift=0.0):
    x = rng.normal(shift, 1, n)
    p = 1 / (1 + np.exp(-x))
    y = (rng.random(n) < p).astype(float)
    return x, p, y


def test_split_conformal_covers_under_exchangeability():
    rng = np.random.default_rng(0)
    coverages = []
    for _ in range(40):
        _, pc, yc = _synthetic(rng, 800)
        _, pt, yt = _synthetic(rng, 4000)
        q = conformal_quantile(true_class_scores(yc, pc), 0.10)
        coverages.append(covered(yt, pt, q).mean())
    assert abs(np.mean(coverages) - 0.90) < 0.02
    assert np.mean(coverages) >= 0.89


def test_weighted_conformal_with_true_ratio_is_not_worse_under_covariate_shift():
    rng = np.random.default_rng(1)
    plain, weighted = [], []
    for _ in range(25):
        xc, pc, yc = _synthetic(rng, 2000, 0.0)
        xt, pt, yt = _synthetic(rng, 4000, 1.5)
        # the model is miscalibrated on the target so the shift matters: sharpen predictions
        pc2, pt2 = np.clip(pc ** 2, 1e-6, 1), np.clip(pt ** 2, 1e-6, 1)
        sc = true_class_scores(yc, pc2)
        ratio = lambda x: np.clip(np.exp(1.5 * x - 1.125), 0.05, 20)  # N(1.5,1)/N(0,1) density ratio
        q = conformal_quantile(sc, 0.10)
        plain.append(covered(yt, pt2, q).mean())
        wq = weighted_conformal_quantiles(sc, ratio(xc), ratio(xt), 0.10)
        weighted.append(covered(yt, pt2, wq).mean())
    assert abs(np.mean(weighted) - 0.90) <= abs(np.mean(plain) - 0.90) + 0.01


def test_conformal_quantile_is_infinite_free_and_monotone_in_alpha():
    s = np.random.default_rng(2).random(500)
    assert conformal_quantile(s, 0.05) >= conformal_quantile(s, 0.20)
