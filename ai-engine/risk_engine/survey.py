"""Complex-survey tools for NHANES: a PSU-within-stratum bootstrap and direct age standardisation.

NHANES is a stratified, clustered sample. Participants in one primary sampling unit (PSU, a county or group of counties)
resemble each other, so resampling individual people (the naive bootstrap) pretends there are more independent
observations than there are and gives intervals that are too narrow.

Design variables in the pooled table (see training/fetch_nhanes.py): `cycle`, `stratum` (SDMVSTRA), `psu` (SDMVPSU).
Strata and PSUs are only unique within a cycle, so the unique stratum is (cycle, stratum) and the unique PSU is
(cycle, stratum, psu).

Bootstrap method "simple" (the standard simple approach): within every stratum the PSUs are resampled WITH replacement, as
many draws as the stratum has PSUs, and every participant of a drawn PSU comes along (a PSU drawn twice counts twice).
Sampling stays inside strata. With only 2 or 3 PSUs per stratum this is noisy, and it is biased narrow: for a stratum with
n PSUs the resampling variance of a mean is (n - 1) / n of the design variance (one half for n = 2).
Method "rao_wu" (Rao and Wu 1988: n - 1 draws per stratum with replacement, counts scaled by n / (n - 1)) removes that bias
for linear statistics. It is the same resampling of PSUs within strata, and it is the one used for the INTERVALS REPORTED in
the validation report and the model cards; the simple method's widths are reported beside it. A stratum with a single PSU
cannot be resampled and is kept as it is.
"""
from __future__ import annotations

from dataclasses import dataclass
import numpy as np
import pandas as pd

# Direct age standardisation to the 2000 US projected population, adults 20 and over in the groups the NCHS diabetes data
# briefs use (20-39, 40-59, 60 and over). Weights are NCHS Statistical Notes No. 20 (2001), Table 2, distribution #12
# (77,670 / 72,816 / 45,364 thousand of 195,850 thousand). Data Brief No. 516 (2024) states the groups and "U.S. Census 2000
# population"; the weights are not printed in the brief, so the Statistical Notes table is the source of the numbers.
# (The 0.420263 / 0.357202 / 0.222535 set sometimes quoted is the same calculation for ages 18 and over: 18-39 / 40-59 / 60+.)
AGE_GROUP_LOWER_BOUNDS = (20, 40, 60)
STANDARD_WEIGHTS = (0.396579, 0.371795, 0.231626)
STANDARD_WEIGHTS_18_PLUS = (0.420263, 0.357202, 0.222535)
BOOTSTRAP_METHODS = ("simple", "rao_wu")


@dataclass(frozen=True)
class SurveyDesign:
    """Row -> PSU -> stratum structure. Build with `SurveyDesign.from_frame`."""

    psu_of_row: np.ndarray  # PSU index (0..P-1) of every row
    strata: tuple[np.ndarray, ...]  # for every stratum, the indices of its PSUs

    @classmethod
    def from_frame(cls, frame: pd.DataFrame) -> "SurveyDesign":
        stratum_codes = pd.factorize(pd.MultiIndex.from_arrays([frame["cycle"], frame["stratum"]]))[0]
        psu_codes, psu_keys = pd.factorize(pd.MultiIndex.from_arrays([frame["cycle"], frame["stratum"], frame["psu"]]))
        stratum_of_psu = np.empty(len(psu_keys), dtype=int)
        stratum_of_psu[psu_codes] = stratum_codes
        order = np.argsort(stratum_of_psu, kind="stable")
        boundaries = np.flatnonzero(np.diff(stratum_of_psu[order])) + 1
        return cls(psu_of_row=psu_codes, strata=tuple(np.split(order, boundaries)))

    @property
    def psu_count(self) -> int:
        return int(self.psu_of_row.max()) + 1 if len(self.psu_of_row) else 0

    def psu_multipliers(self, rng: np.random.Generator, method: str = "simple") -> np.ndarray:
        """One bootstrap replicate: how many times each PSU is counted (a weight multiplier), shape (P,)."""
        if method not in BOOTSTRAP_METHODS:
            raise ValueError(f"method must be one of {BOOTSTRAP_METHODS}")
        counts = np.ones(self.psu_count)
        for psus in self.strata:
            size = len(psus)
            if size < 2:
                continue  # one PSU in the stratum: nothing to resample
            draws = size if method == "simple" else size - 1
            picked = np.bincount(rng.integers(0, size, draws), minlength=size).astype(float)
            counts[psus] = picked if method == "simple" else picked * size / (size - 1)
        return counts

    def replicate_weights(self, repeats: int, seed: int = 11, method: str = "simple") -> np.ndarray:
        """Bootstrap multipliers per row for `repeats` replicates, shape (repeats, rows). Zero means the row's PSU was not drawn."""
        rng = np.random.default_rng(seed)
        return np.vstack([self.psu_multipliers(rng, method)[self.psu_of_row] for _ in range(repeats)])


def weighted_mean(values: np.ndarray, weights: np.ndarray) -> float:
    return float(np.sum(values * weights) / np.sum(weights))


def age_standardised(indicator: np.ndarray, age: np.ndarray, weights: np.ndarray, standard: tuple[float, ...] = STANDARD_WEIGHTS, lower: tuple[int, ...] = AGE_GROUP_LOWER_BOUNDS) -> float:
    """Direct age-standardised weighted proportion: sum over age groups of standard weight x weighted proportion in the group.

    Rows below the first age bound are ignored. A group with no weight makes the result NaN (it cannot be standardised).
    """
    indicator, age, weights = (np.asarray(a, dtype=float) for a in (indicator, age, weights))
    bounds = list(lower) + [np.inf]
    total = 0.0
    for low, high, share in zip(bounds[:-1], bounds[1:], standard):
        in_group = (age >= low) & (age < high) & np.isfinite(indicator) & (weights > 0)
        if not in_group.any():
            return float("nan")
        total += share * weighted_mean(indicator[in_group], weights[in_group])
    return total


def prevalence_with_design_interval(
    frame: pd.DataFrame, indicator: np.ndarray, weights: np.ndarray, repeats: int = 400, seed: int = 3, method: str = "rao_wu", level: float = 0.95
) -> dict:
    """Age-standardised weighted prevalence of `indicator` with a design-based percentile bootstrap interval.

    `frame` holds the rows with a usable indicator (age, cycle, stratum, psu). The default replicate method is Rao-Wu because
    a per-cycle sample has only 2 to 3 PSUs per stratum, where the simple method is clearly too narrow.
    """
    ages = frame["age"].to_numpy(dtype=float)
    estimate = age_standardised(indicator, ages, weights)
    replicates = SurveyDesign.from_frame(frame).replicate_weights(repeats, seed, method)
    draws = np.array([age_standardised(indicator, ages, weights * row) for row in replicates])
    draws = draws[np.isfinite(draws)]
    tail = (1 - level) / 2 * 100
    low, high = (float(np.percentile(draws, tail)), float(np.percentile(draws, 100 - tail))) if len(draws) else (float("nan"), float("nan"))
    return {"estimate": estimate, "low": low, "high": high, "n": int(len(frame))}


def interval_width(ci: list[float]) -> float:
    return float(ci[1] - ci[0])

