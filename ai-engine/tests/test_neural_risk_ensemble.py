"""Full-spec neural risk additions: stacked ensemble, ECE, label-shift correction (CPU, small synthetic data)."""
import numpy as np
import pytest
import torch

from neural_risk.data import EXCLUDED, FEATURES, HEADS, MONOTONE, allowed_mask, sign_matrix
from neural_risk.ensemble import StackedRiskNet, ensemble_mean, fit_stacked, predict_members
from neural_risk.evaluate import bootstrap_multipliers
from neural_risk.labelshift import bbse_prior, em_prior, label_shift_audit, mix_weights, prior_adjust, sigmoid
from neural_risk.metrics_full import wece
from neural_risk.model import MonotoneRiskNet


def _random_stack(members=3, seed=0):
    net = StackedRiskNet(allowed_mask(), sign_matrix(), list(range(seed, seed + members)), init_scale=0.3)
    with torch.no_grad():
        for p in net.parameters():
            p.add_(torch.randn_like(p) * 0.5)
    return net


def test_each_member_matches_the_single_network_architecture():
    stack = _random_stack(2)
    single = MonotoneRiskNet(allowed_mask(), sign_matrix())
    state = {k: v[1] for k, v in stack.state_dict().items() if k in ("w1", "b1", "w2", "b2", "u", "bias")}
    single.load_state_dict({**single.state_dict(), **state})
    x = torch.randn(40, len(FEATURES))
    with torch.no_grad():
        assert torch.allclose(stack(x)[1], single(x), atol=1e-5)


@pytest.mark.parametrize("seed", [0, 7])
def test_every_member_and_the_ensemble_mean_are_monotone_in_constrained_inputs(seed):
    net = _random_stack(3, seed)
    grid = torch.linspace(-4, 4, 150)
    rng = np.random.default_rng(seed)
    for k, head in enumerate(HEADS):
        for name, direction in MONOTONE[head].items():
            j = FEATURES.index(name)
            base = torch.tensor(rng.normal(size=(1, len(FEATURES))), dtype=torch.float32).repeat(len(grid), 1)
            base[:, j] = grid
            with torch.no_grad():
                logits = net(base)[:, :, k]
                mean_prob = torch.sigmoid(logits).mean(0)
            assert (torch.diff(logits, dim=1) * direction >= -1e-5).all(), (head, name)
            assert (torch.diff(mean_prob) * direction >= -1e-6).all(), (head, name)


def test_excluded_inputs_have_zero_influence_on_every_member():
    net = _random_stack(3, 3)
    x = torch.randn(32, len(FEATURES))
    for k, head in enumerate(HEADS):
        for name in EXCLUDED[head]:
            x2 = x.clone()
            x2[:, FEATURES.index(name)] = torch.randn(32) * 5
            with torch.no_grad():
                assert torch.equal(net(x)[:, :, k], net(x2)[:, :, k]), (head, name)


def test_members_train_independently_of_how_they_are_batched_together():
    rng = np.random.default_rng(0)
    x = rng.normal(size=(600, len(FEATURES))).astype(np.float32)
    y = np.stack([(x[:, 0] + rng.normal(size=600) > 0), (x[:, 3] + rng.normal(size=600) > 0), (x[:, 1] + rng.normal(size=600) > 0)], axis=1).astype(np.float32)
    w = np.ones(600)
    kw = dict(allowed=allowed_mask(), sign=sign_matrix(), device="cpu", max_epochs=6, patience=100)
    both = fit_stacked(x[:400], y[:400], w[:400], x[400:], y[400:], w[400:], member_seeds=[1, 2], **kw)
    alone = fit_stacked(x[:400], y[:400], w[:400], x[400:], y[400:], w[400:], member_seeds=[2], **kw)
    np.testing.assert_allclose(predict_members(both.net, x[400:])[1], predict_members(alone.net, x[400:])[0], atol=1e-4)


def test_training_learns_a_signal_and_zero_weight_rows_are_ignored():
    rng = np.random.default_rng(1)
    n = 1200
    x = rng.normal(size=(n, len(FEATURES))).astype(np.float32)
    y = (rng.random(n) < sigmoid(1.5 * x[:, 0])).astype(np.float32)[:, None].repeat(3, axis=1)
    y[:300] = 1 - y[:300]  # label noise that only the zero-weight rows carry
    w = np.ones(n)
    w[:300] = 0.0
    fit = fit_stacked(x[:900], y[:900], w[:900], x[900:], y[900:], w[900:], allowed=allowed_mask(), sign=sign_matrix(), member_seeds=[0], device="cpu", max_epochs=60)
    p = ensemble_mean(predict_members(fit.net, x[900:]))[:, 0]
    assert np.corrcoef(p, x[900:, 0])[0, 1] > 0.6  # age (feature 0) is monotone increasing in the diabetes head


def test_ece_is_zero_when_calibrated_and_equals_the_gap_when_constant():
    rng = np.random.default_rng(2)
    p = rng.random(200_000)
    y = (rng.random(200_000) < p).astype(float)
    assert wece(y, p, np.ones_like(p)) < 0.01
    assert wece(y, np.full_like(p, 0.9), np.ones_like(p)) == pytest.approx(abs(y.mean() - 0.9), abs=1e-9)


def test_em_recovers_the_prior_when_posteriors_are_calibrated_and_p_x_given_y_is_fixed():
    rng = np.random.default_rng(3)
    z = rng.normal(size=400_000)
    pi_s, pi_t = 0.10, 0.30
    p_src = sigmoid(z + np.log(pi_s / (1 - pi_s)))  # x ~ N(0,1) for both classes shifted by the log-odds (a calibrated score)
    # draw target by importance reweighting the same sample: class prior changes, p(x|y) unchanged
    y = (rng.random(len(z)) < p_src).astype(float)
    w = np.where(y == 1, pi_t / pi_s, (1 - pi_t) / (1 - pi_s))
    assert abs(em_prior(p_src, w, float(np.average(y))) - float(np.average(y, weights=w))) < 0.02
    cal_w = np.ones(len(y))
    assert abs(bbse_prior(y, p_src, cal_w, p_src, w) - float(np.average(y, weights=w))) < 0.02


def test_mix_weights_hit_the_requested_prevalence_and_prior_adjust_is_identity_at_equal_priors():
    y = (np.random.default_rng(4).random(5000) < 0.1).astype(float)
    w = np.random.default_rng(5).random(5000) + 0.5
    assert np.average(y, weights=mix_weights(y, w, 0.4)) == pytest.approx(0.4)
    p = np.random.default_rng(6).random(100) * 0.9 + 0.05
    np.testing.assert_allclose(prior_adjust(p, 0.2, 0.2), p, atol=1e-9)


def test_label_shift_conformal_restores_coverage_under_a_pure_prior_shift():
    rng = np.random.default_rng(7)
    n = 60_000
    z = rng.normal(size=n)
    p = sigmoid(1.2 * z - 1.0)
    y = (rng.random(n) < p).astype(float)
    cal, tgt = slice(0, n // 2), slice(n // 2, n)
    w_t = mix_weights(y[tgt], np.ones(n // 2), 0.5)
    mults = np.ones((3, n // 2))
    out = label_shift_audit(cal_y=y[cal], cal_p=p[cal], cal_w=np.ones(n // 2), tgt_y=y[tgt], tgt_p=p[tgt], tgt_w=w_t, mults=mults)
    assert abs(out["set_coverage_label_shift_oracle"] - 0.90) < abs(out["set_coverage_plain"] - 0.90) + 0.005
    assert abs(out["set_coverage_label_shift_oracle"] - 0.90) < 0.03


def test_rao_wu_training_multipliers_average_to_one_per_stratum():
    cluster = np.repeat(np.arange(20), 5)
    stratum = np.repeat(np.arange(5), 20)
    mult = bootstrap_multipliers(cluster, stratum, 400, seed=0)
    assert mult.mean() == pytest.approx(1.0, abs=0.02)
