"""How many CPU threads PyTorch should use. In a container capped at 2 CPUs on a 12-core host, torch's own default
(the host's cores) made one scan take 15 s instead of 2 s."""
import pytest

import xray_model


@pytest.mark.parametrize(
    "cgroup_v2, host, expected",
    [
        ("200000 100000\n", 12, 2),   # `cpus: 2`
        ("150000 100000\n", 12, 2),   # a fraction rounds up
        ("50000 100000\n", 12, 1),    # less than one CPU still gets one thread
        ("max 100000\n", 12, 12),     # no limit: the host's cores
        ("1600000 100000\n", 4, 4),   # a quota above the host's cores is capped by them
        (None, 8, 8),                 # no cgroup file (not in a container)
        ("garbage", 8, 8),
    ],
)
def test_threads_follow_the_cpu_quota(cgroup_v2, host, expected):
    assert xray_model.usable_cpus(cgroup_v2, host) == expected


def test_environment_override_wins(monkeypatch):
    monkeypatch.setenv("XRAY_TORCH_THREADS", "3")
    assert xray_model.torch_threads() == 3


@pytest.mark.parametrize("value", ["0", "-1", "many", ""])
def test_bad_override_is_ignored(monkeypatch, value):
    monkeypatch.setenv("XRAY_TORCH_THREADS", value)
    assert xray_model.torch_threads() >= 1
