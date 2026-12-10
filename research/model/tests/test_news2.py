import math

import pandas as pd
import pytest

from batonmodel.news2 import fahrenheit_to_celsius, news2_range, clean_vitals


def row(**values):
    base = dict(temperature_c=37.0, heartrate=80, resprate=16, o2sat=98, sbp=120)
    base.update(values)
    return pd.DataFrame([base])


def test_a_normal_set_scores_0_to_5_because_avpu_and_oxygen_are_unknown():
    out = news2_range(row())
    assert out.loc[0, "news2_min"] == 0
    assert out.loc[0, "news2_max"] == 5  # AVPU 0–3, oxygen 0–2
    assert out.loc[0, "news2_missing"] == 0


def test_bands_follow_the_rcp_chart():
    # RR 25 → 3, SpO2 92 → 2, SBP 95 → 2, HR 115 → 2, temp 39.2 → 2
    out = news2_range(row(resprate=25, o2sat=92, sbp=95, heartrate=115, temperature_c=39.2))
    assert out.loc[0, "news2_min"] == 11
    assert out.loc[0, "news2_max"] == 16


@pytest.mark.parametrize(
    "field,value,points",
    [
        ("resprate", 8, 3), ("resprate", 11, 1), ("resprate", 20, 0), ("resprate", 24, 2),
        ("o2sat", 91, 3), ("o2sat", 93, 2), ("o2sat", 95, 1), ("o2sat", 96, 0),
        ("sbp", 90, 3), ("sbp", 100, 2), ("sbp", 110, 1), ("sbp", 219, 0), ("sbp", 220, 3),
        ("heartrate", 40, 3), ("heartrate", 50, 1), ("heartrate", 90, 0), ("heartrate", 110, 1), ("heartrate", 130, 2), ("heartrate", 131, 3),
        ("temperature_c", 35.0, 3), ("temperature_c", 36.0, 1), ("temperature_c", 38.0, 0), ("temperature_c", 39.0, 1), ("temperature_c", 39.1, 2),
    ],
)
def test_each_band_edge(field, value, points):
    assert news2_range(row(**{field: value})).loc[0, "news2_min"] == points


def test_a_missing_parameter_widens_the_range_by_three_and_is_never_zero():
    out = news2_range(row(resprate=float("nan")))
    assert out.loc[0, "news2_min"] == 0
    assert out.loc[0, "news2_max"] == 8
    assert out.loc[0, "news2_missing"] == 1


def test_rates_round_half_up_before_banding():
    # 90.5 rounds to 91 → 1 point; 20.4 rounds to 20 → 0 points
    assert news2_range(row(heartrate=90.5)).loc[0, "news2_min"] == 1
    assert news2_range(row(resprate=20.4)).loc[0, "news2_min"] == 0


def test_fahrenheit_converts_to_celsius():
    assert fahrenheit_to_celsius(98.6) == pytest.approx(37.0)
    assert math.isnan(fahrenheit_to_celsius(float("nan")))


def test_implausible_values_become_missing():
    raw = pd.DataFrame([dict(temperature=0.0, heartrate=999, resprate=0, o2sat=150, sbp=30, dbp=500)])
    clean = clean_vitals(raw)
    for column in ["temperature_c", "heartrate", "resprate", "o2sat", "sbp", "dbp"]:
        assert pd.isna(clean.loc[0, column]), column


def test_plausible_values_are_kept_and_temperature_is_in_celsius():
    raw = pd.DataFrame([dict(temperature=101.3, heartrate=88, resprate=18, o2sat=97, sbp=130, dbp=70)])
    clean = clean_vitals(raw)
    assert clean.loc[0, "temperature_c"] == pytest.approx(38.5)
    assert clean.loc[0, "heartrate"] == 88
