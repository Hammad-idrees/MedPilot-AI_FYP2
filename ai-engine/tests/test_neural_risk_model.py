import numpy as np
import pytest
import torch

from neural_risk.data import EXCLUDED, FEATURES, HEADS, MONOTONE, allowed_mask, sign_matrix
from neural_risk.evaluate import rao_wu_multipliers
from neural_risk.model import MonotoneRiskNet


def _random_net(seed: int) -> MonotoneRiskNet:
    torch.manual_seed(seed)
    net = MonotoneRiskNet(allowed_mask(), sign_matrix())
    with torch.no_grad():  # arbitrary (not just initial) parameter values
        for p in net.parameters():
            p.add_(torch.randn_like(p) * 0.5)
    return net


@pytest.mark.parametrize("seed", [0, 1, 2])
def test_constrained_variables_are_monotone_on_a_grid(seed):
    net = _random_net(seed)
    grid = torch.linspace(-4, 4, 200)
    rng = np.random.default_rng(seed)
    for k, head in enumerate(HEADS):
        for name, direction in MONOTONE[head].items():
            j = FEATURES.index(name)
            for _ in range(5):
                base = torch.tensor(rng.normal(size=(1, len(FEATURES))), dtype=torch.float32).repeat(len(grid), 1)
                base[:, j] = grid
                with torch.no_grad():
                    logit = net(base)[:, k]
                diffs = torch.diff(logit) * direction
                assert (diffs >= -1e-5).all(), (head, name)


def test_excluded_variables_have_zero_influence():
    net = _random_net(3)
    x = torch.randn(64, len(FEATURES))
    for k, head in enumerate(HEADS):
        for name in EXCLUDED[head]:
            j = FEATURES.index(name)
            x2 = x.clone()
            x2[:, j] = torch.randn(64) * 5
            with torch.no_grad():
                assert torch.equal(net(x)[:, k], net(x2)[:, k]), (head, name)


def test_unconstrained_variable_can_be_nonmonotone():
    net = _random_net(4)
    j = FEATURES.index("sodium")  # unconstrained for every head
    grid = torch.linspace(-4, 4, 400)
    base = torch.zeros(400, len(FEATURES))
    base[:, j] = grid
    with torch.no_grad():
        d = torch.diff(net(base)[:, 0])
    assert (d > 0).any() and (d < 0).any()


def test_rao_wu_multipliers_preserve_total_weight_in_expectation():
    cluster = np.repeat(np.arange(12), 5)
    stratum = np.repeat(np.arange(4), 15)
    rng = np.random.default_rng(0)
    means = np.mean([rao_wu_multipliers(cluster, stratum, rng).mean() for _ in range(400)])
    assert abs(means - 1.0) < 0.05


def test_kidney_label_is_the_existing_definition():
    from neural_risk.data import build_labels
    from risk_engine.nhanes import labelled, load_nhanes

    frame = load_nhanes()
    mine = build_labels(frame)[:, 2]
    _, label = labelled("kidney", frame)
    assert int(np.nansum(mine)) == int(label.sum()) and int((~np.isnan(mine)).sum()) == len(label)
