import numpy as np
import pandas as pd
import pytest

from batonmodel.advisory import band, decide, band_table

# The same table as Baton.Core AiAdvisoryTests: both languages must agree.
TABLE = [
    (0.5, None, "Alert"), (0.5, 0, "LookAgain"), (0.5, 1, "Alert"), (0.5, 2, "Alert"), (0.5, 3, "Alert"),
    (0.10, None, "Silent"), (0.10, 0, "Silent"), (0.10, 1, "Silent"), (0.10, 2, "RaiseNurseConcern"), (0.10, 3, "RaiseNurseConcern"),
    (0.01, None, "Silent"), (0.01, 0, "Silent"), (0.01, 1, "Silent"), (0.01, 2, "LookAgain"), (0.01, 3, "LookAgain"),
    (None, None, "Silent"), (None, 3, "Silent"),
]


@pytest.mark.parametrize("risk,concern,expected", TABLE)
def test_the_rule_table_matches_the_core(risk, concern, expected):
    assert decide(risk, concern) == expected


def test_band_edges():
    assert band(0.20) == "ConfidentHigh"
    assert band(0.03) == "Uncertain"
    assert band(0.0299) == "ConfidentLow"


@pytest.mark.parametrize("risk", [-0.1, 1.1, float("nan")])
def test_bad_risk(risk):
    with pytest.raises(ValueError):
        decide(risk, None)


def test_bad_thresholds():
    with pytest.raises(ValueError):
        band(0.1, quiet_below=0.3, alert_at=0.2)


def test_the_band_table_counts_each_band_with_its_event_rate():
    rng = np.random.default_rng(0)
    p = rng.uniform(0, 0.5, 3000)
    y = (rng.random(3000) < p).astype(int)
    table = band_table(y, p, model="m")
    assert list(table["band"]) == ["ConfidentHigh", "Uncertain", "ConfidentLow"]
    assert table["n"].sum() == 3000
    rates = table.set_index("band")["observed_rate"]
    assert rates["ConfidentHigh"] > rates["Uncertain"] > rates["ConfidentLow"]
    assert table["share_of_events"].sum() == pytest.approx(1.0)
