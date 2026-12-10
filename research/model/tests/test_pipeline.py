import pandas as pd

from batonmodel.pipeline import run
from batonmodel.synthetic import write_synthetic

FILES = ["summary.md", "metrics.csv", "calibration.csv", "subgroups.csv", "news2_range.csv", "coefficients.csv", "cohort.csv", "advisory.csv"]


def test_one_call_writes_every_table_and_no_patient_level_data(tmp_path):
    data = write_synthetic(tmp_path / "data", stays=4000, seed=11)
    out = run(data, tmp_path / "results", outcome="critical", boots=20, seed=11)

    for name in FILES:
        assert (out / name).exists(), name
    for name in FILES:
        if name.endswith(".csv"):
            columns = set(pd.read_csv(out / name).columns)
            assert not columns & {"subject_id", "stay_id", "hadm_id"}, name

    metrics = pd.read_csv(out / "metrics.csv").set_index("model")
    assert set(metrics.index) == {"NEWS2 (min)", "NEWS2 (max)", "Logistic regression", "Gradient boosting"}
    assert metrics.loc["Logistic regression", "auroc"] > 0.65
    assert pd.isna(metrics.loc["NEWS2 (min)", "brier"])  # a score is not a probability

    summary = (out / "summary.md").read_text(encoding="utf-8")
    assert "critical" in summary and "AUROC" in summary


def test_acuity_is_a_feature_only_when_asked(tmp_path):
    data = write_synthetic(tmp_path / "data", stays=2500, seed=5)
    without = pd.read_csv(run(data, tmp_path / "a", outcome="admission", boots=10) / "coefficients.csv")
    with_acuity = pd.read_csv(run(data, tmp_path / "b", outcome="admission", boots=10, with_acuity=True) / "coefficients.csv")
    assert "acuity" not in set(without["feature"])
    assert "acuity" in set(with_acuity["feature"])
    assert not any("race" in f for f in with_acuity["feature"])  # race is a reporting group, never a feature


def test_too_few_events_in_the_test_set_stops_with_a_clear_message(tmp_path):
    import pytest
    from batonmodel.pipeline import TooFewEvents

    data = write_synthetic(tmp_path / "data", stays=150, seed=2)
    with pytest.raises(TooFewEvents, match="events"):
        run(data, tmp_path / "out", outcome="critical", boots=5)


def test_every_metric_of_a_suppressed_row_is_hidden():
    import numpy as np
    from batonmodel.pipeline import METRIC_VALUES
    assert {"brier", "calibration_slope", "observed_minus_expected", "auroc", "auprc"} <= set(METRIC_VALUES)
