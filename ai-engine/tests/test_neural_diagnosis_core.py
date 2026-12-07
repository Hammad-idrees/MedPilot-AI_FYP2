import sys
from pathlib import Path

import numpy as np
import torch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from neural_diagnosis.conformal import fit_thresholds, predict_sets, set_metrics  # noqa: E402
from neural_diagnosis.model import DiagnosisNet, build_tokens, sample_mask, severity_weights  # noqa: E402


def _synthetic(n, C, rng):
    y = rng.integers(0, C, n)
    logits = rng.normal(size=(n, C)) + 2.0 * np.eye(C)[y]
    P = np.exp(logits)
    return P / P.sum(1, keepdims=True), y


def test_class_conditional_coverage_on_synthetic_data():
    rng = np.random.default_rng(0)
    C = 5
    Pc, yc = _synthetic(6000, C, rng)
    Pt, yt = _synthetic(6000, C, rng)
    q, rare = fit_thresholds(Pc, yc, alpha=0.10)
    assert rare == []
    m = set_metrics(predict_sets(Pt, q), yt, [str(i) for i in range(C)])
    assert all(v >= 0.87 for v in m["coverage_per_disease"].values())
    assert m["overall_coverage"] >= 0.88


def test_rare_classes_are_always_listed():
    rng = np.random.default_rng(1)
    P, y = _synthetic(2000, 4, rng)
    y[:6] = 3
    keep = (y != 3) | (np.arange(len(y)) < 6)
    q, rare = fit_thresholds(P[keep], y[keep], alpha=0.10, min_n=15)
    assert rare == [3] and np.isinf(q[3])
    q2, _ = fit_thresholds(P[keep], y[keep], alpha=0.10, min_n=20, rare_mode="pool")
    assert np.isfinite(q2[3])


def _net():
    torch.manual_seed(0)
    return DiagnosisNet(30, 6, torch.randint(0, 6, (30,)), n_diseases=7).eval()


def test_encoder_is_permutation_invariant():
    net = _net()
    tok = torch.tensor([[3, 7, 11, 20]])
    val = torch.tensor([[1, 0, 1, 1]])
    valid = torch.ones(1, 4, dtype=torch.bool)
    age, sex = torch.tensor([4]), torch.tensor([1])
    perm = torch.tensor([2, 0, 3, 1])
    with torch.no_grad():
        a = net(tok, val, valid, age, sex)[0]
        b = net(tok[:, perm], val[:, perm], valid, age, sex)[0]
    assert torch.allclose(a, b, atol=1e-5)


def test_padding_does_not_change_output():
    net = _net()
    tok = torch.tensor([[3, 7, 11]])
    val = torch.tensor([[1, 0, 1]])
    age, sex = torch.tensor([4]), torch.tensor([0])
    tok2 = torch.tensor([[3, 7, 11, 5, 9]])
    val2 = torch.tensor([[1, 0, 1, 1, 1]])
    valid2 = torch.tensor([[True, True, True, False, False]])
    with torch.no_grad():
        a = net(tok, val, torch.ones(1, 3, dtype=torch.bool), age, sex)[0]
        b = net(tok2, val2, valid2, age, sex)[0]
    assert torch.allclose(a, b, atol=1e-5)


def test_masking_keeps_initial_and_never_invents_positives():
    g = torch.Generator().manual_seed(0)
    X = torch.rand(500, 40, generator=g) < 0.2
    init = torch.zeros(500, dtype=torch.long)
    X[:, 0] = True
    S = sample_mask(X, init, g)
    assert S[:, 0].all()
    assert S.any(1).all()
    assert (S & X).sum() < X.sum()  # something is hidden on average
    tok, val, valid = build_tokens(S, X.long())
    assert valid.sum() == S.sum()
    shown_vals = val[valid]
    assert set(shown_vals.tolist()) <= {0, 1}


def test_severity_weight_level1_is_largest():
    w = severity_weights([1, 3, 5], 1.0, "cpu")
    assert w[0] > w[1] > w[2] and float(w[2]) == 1.0


def test_ensure_nonempty_only_adds_members():
    rng = np.random.default_rng(2)
    P, y = _synthetic(500, 4, rng)
    q = np.full(4, 0.0)  # forces empty sets
    raw = predict_sets(P, q)
    fixed = predict_sets(P, q, ensure_nonempty=True)
    assert raw.sum() == 0 and (fixed.sum(1) == 1).all()
    assert (fixed >= raw).all()


def test_clopper_pearson_brackets_point_estimate():
    from neural_diagnosis.conformal import clopper_pearson
    lo, hi = clopper_pearson(9, 10)
    assert lo < 0.9 < hi and 0.0 <= lo and hi <= 1.0
    assert clopper_pearson(10, 10)[1] == 1.0
