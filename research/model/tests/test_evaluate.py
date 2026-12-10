import numpy as np
import pandas as pd
import pytest

from batonmodel.evaluate import auroc_ci, calibration, calibration_table, suppress, SMALL_CELL
from batonmodel.models import patient_split


def test_the_split_keeps_each_patient_on_one_side():
    cohort = pd.DataFrame({"subject_id": np.repeat(np.arange(200), 3), "outcome": np.tile([0, 1, 0], 200)})
    train, test = patient_split(cohort, seed=1)
    assert set(cohort.loc[train, "subject_id"]).isdisjoint(cohort.loc[test, "subject_id"])
    assert 0.2 < len(test) / len(cohort) < 0.4


def test_a_perfect_score_has_auroc_one_and_the_ci_brackets_the_estimate():
    rng = np.random.default_rng(0)
    y = rng.integers(0, 2, 400)
    point, low, high = auroc_ci(y, y + rng.random(400) * 0.5, boots=50, seed=0)
    assert point == 1.0
    noisy = auroc_ci(y, y + rng.normal(0, 1, 400), boots=100, seed=0)
    assert noisy[1] <= noisy[0] <= noisy[2]


def test_well_calibrated_probabilities_have_slope_near_one_and_no_offset():
    rng = np.random.default_rng(1)
    p = rng.uniform(0.02, 0.6, 20000)
    y = (rng.random(20000) < p).astype(int)
    result = calibration(y, p)
    assert result["calibration_slope"] == pytest.approx(1.0, abs=0.08)
    assert result["observed_minus_expected"] == pytest.approx(0.0, abs=0.01)


def test_overconfident_probabilities_have_slope_below_one():
    rng = np.random.default_rng(2)
    p = rng.uniform(0.05, 0.5, 20000)
    y = (rng.random(20000) < p).astype(int)
    logit = np.log(p / (1 - p)) * 2
    assert calibration(y, 1 / (1 + np.exp(-logit)))["calibration_slope"] < 0.7


def test_small_counts_are_suppressed_with_what_they_were_built_from():
    table = pd.DataFrame({"group": ["a", "b"], "n": [500, 8], "events": [40, 3], "observed_rate": [0.08, 0.375], "auroc": [0.8, 0.9]})
    out = suppress(table, counts=["n", "events"], derived=["observed_rate", "auroc"])
    assert out.loc[0, "n"] == "500" and out.loc[0, "auroc"] == 0.8
    assert out.loc[1, "n"] == f"<{SMALL_CELL}" and out.loc[1, "events"] == f"<{SMALL_CELL}"
    assert pd.isna(out.loc[1, "observed_rate"]) and pd.isna(out.loc[1, "auroc"])


def test_non_events_below_ten_also_suppress():
    table = pd.DataFrame({"n": [100], "events": [95], "auroc": [0.7]})
    out = suppress(table, counts=["n", "events"], derived=["auroc"])
    assert pd.isna(out.loc[0, "auroc"])


def test_the_calibration_table_has_ten_bins_of_mean_risk_and_observed_rate():
    rng = np.random.default_rng(3)
    p = rng.uniform(0, 1, 5000)
    y = (rng.random(5000) < p).astype(int)
    table = calibration_table(y, p, model="m")
    assert len(table) == 10
    assert (table["mean_predicted"].diff().dropna() > 0).all()
    assert table["observed_rate"].iloc[-1] > table["observed_rate"].iloc[0]
