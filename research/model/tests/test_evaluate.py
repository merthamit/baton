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


def test_a_lone_small_cell_in_a_group_takes_a_second_cell_with_it():
    # The group total is published elsewhere, so one hidden cell could be found by subtraction.
    table = pd.DataFrame({
        "grouping": ["sex", "sex", "race", "race", "race"],
        "group": ["F", "M", "A", "B", "C"],
        "n": [500, 8, 400, 300, 9],
        "events": [40, 3, 30, 25, 2],
        "auroc": [0.8, 0.9, 0.7, 0.75, 0.6],
    })
    out = suppress(table, counts=["n", "events"], derived=["auroc"], group="grouping").set_index("group")
    assert out.loc["M", "n"] == "<10" and out.loc["F", "n"] == "suppressed"
    assert out.loc["F", "events"] == "suppressed" and pd.isna(out.loc["F", "auroc"])
    assert out.loc["C", "n"] == "<10" and out.loc["B", "n"] == "suppressed" and out.loc["A", "n"] == "400"
    assert out.loc["B", "events"] == "suppressed" and out.loc["A", "events"] == "30"
    assert pd.isna(out.loc["B", "auroc"]) and out.loc["A", "auroc"] == 0.7


def test_two_hidden_cells_need_no_complement():
    table = pd.DataFrame({"grouping": ["g"] * 3, "n": [500, 8, 9], "events": [40, 3, 2], "auroc": [0.8, 0.9, 0.6]})
    out = suppress(table, counts=["n", "events"], derived=["auroc"], group="grouping")
    assert out.loc[0, "n"] == "500" and out.loc[0, "auroc"] == 0.8


def test_the_validation_split_for_early_stopping_is_by_patient_too():
    cohort = pd.DataFrame({"subject_id": np.repeat(np.arange(300), 2), "outcome": np.tile([0, 1], 300)})
    train, _ = patient_split(cohort, seed=4)
    fit, val = patient_split(cohort.loc[train], test_size=0.15, seed=4)
    assert set(fit) | set(val) == set(train)
    assert set(cohort.loc[fit, "subject_id"]).isdisjoint(cohort.loc[val, "subject_id"])
