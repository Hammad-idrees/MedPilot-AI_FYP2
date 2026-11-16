import numpy as np
import pandas as pd
import pytest

from diagnosis_engine.real_dengue import FEATURES, PLATELET_BINS, RAW, likelihood_ratios, load_dhaka


@pytest.mark.skipif(not RAW.exists(), reason="the Dhaka dengue dataset is not present")
def test_dhaka_loader_drops_the_tests_that_decided_the_outcome():
    frame, y = load_dhaka()
    assert list(frame.columns) == FEATURES
    assert not {"NS1", "IgG", "IgM"} & set(frame.columns)
    assert len(frame) == 1000 and set(y.unique()) == {0, 1}
    # converted to the application's unit (x10^3/uL)
    assert 10 < frame["platelets_k"].median() < 500 and 1 < frame["wbc_k"].median() < 30


def test_likelihood_ratio_is_the_ratio_of_proportions_with_a_bootstrap_interval():
    # 80 of 100 dengue patients and 10 of 100 others have platelets below 100: ratio about 0.80 / 0.10 = 8
    x = pd.Series([50] * 80 + [200] * 20 + [50] * 10 + [200] * 90, dtype=float)
    y = pd.Series([1] * 100 + [0] * 100)
    low, mid, high = likelihood_ratios(x, y, PLATELET_BINS, draws=300)
    assert low["ratio"] == pytest.approx((80.5 / 101) / (10.5 / 101), rel=1e-3)
    assert low["ci95"][0] < low["ratio"] < low["ci95"][1]
    assert mid["dengue"] == mid["other"] == 0
    assert high["ratio"] < 1


def test_an_empty_cell_gives_a_finite_ratio():
    x = pd.Series([50.0] * 10 + [200.0] * 10)
    y = pd.Series([1] * 10 + [0] * 10)
    low = likelihood_ratios(x, y, PLATELET_BINS, draws=50)[0]
    assert np.isfinite(low["ratio"]) and low["other"] == 0
