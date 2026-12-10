"""NEWS2 from ED triage vitals, as a range.

MIMIC-IV-ED triage has no AVPU and no "on oxygen" field, so a score is only known between a minimum (alert, on air)
and a maximum (new confusion, on oxygen). A missing or implausible parameter widens the range by 0–3; it is never
counted as 0. SpO2 Scale 1 is assumed (hypercapnic failure is not recorded at triage). Bands: RCP NEWS2 2017,
the same as Baton.Core News2Bands.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

# Values outside these ranges are recording errors, not patients: they become missing.
PLAUSIBLE = {
    "temperature_c": (25.0, 45.0),
    "heartrate": (20, 300),
    "resprate": (1, 80),
    "o2sat": (50, 100),
    "sbp": (40, 300),
    "dbp": (10, 200),
}

PARAMETERS = ["resprate", "o2sat", "sbp", "heartrate", "temperature_c"]
UNKNOWN_CONSCIOUSNESS = 3  # alert 0 … new confusion / V / P / U 3
UNKNOWN_OXYGEN = 2  # air 0 … oxygen 2
MISSING_PARAMETER = 3  # the top of every band


def fahrenheit_to_celsius(value: float) -> float:
    return (value - 32.0) * 5.0 / 9.0


def clean_vitals(triage: pd.DataFrame) -> pd.DataFrame:
    """Triage columns as MIMIC-IV-ED stores them (temperature in °F) → cleaned vitals with temperature in °C."""
    out = pd.DataFrame(index=triage.index)
    out["temperature_c"] = fahrenheit_to_celsius(pd.to_numeric(triage["temperature"], errors="coerce"))
    for column in ["heartrate", "resprate", "o2sat", "sbp", "dbp"]:
        out[column] = pd.to_numeric(triage[column], errors="coerce")
    for column, (low, high) in PLAUSIBLE.items():
        out.loc[(out[column] < low) | (out[column] > high), column] = np.nan
    return out


def _round_half_up(values: pd.Series, decimals: int = 0) -> pd.Series:
    factor = 10.0**decimals
    return np.floor(values * factor + 0.5 + 1e-9) / factor


def _band(values: pd.Series, edges: list[float], points: list[int]) -> pd.Series:
    """points[i] for values ≤ edges[i]; the last point for anything above the last edge; NaN stays NaN."""
    out = pd.Series(np.nan, index=values.index)
    remaining = values.notna()
    for edge, point in zip(edges, points):
        hit = remaining & (values <= edge)
        out[hit] = point
        remaining &= ~hit
    out[remaining] = points[-1]
    return out


def subscores(vitals: pd.DataFrame) -> pd.DataFrame:
    rr = _round_half_up(vitals["resprate"])
    spo2 = _round_half_up(vitals["o2sat"])
    sbp = _round_half_up(vitals["sbp"])
    hr = _round_half_up(vitals["heartrate"])
    temp = _round_half_up(vitals["temperature_c"], 1)
    return pd.DataFrame(
        {
            "resprate": _band(rr, [8, 11, 20, 24], [3, 1, 0, 2, 3]),
            "o2sat": _band(spo2, [91, 93, 95], [3, 2, 1, 0]),
            "sbp": _band(sbp, [90, 100, 110, 219], [3, 2, 1, 0, 3]),
            "heartrate": _band(hr, [40, 50, 90, 110, 130], [3, 1, 0, 1, 2, 3]),
            "temperature_c": _band(temp, [35.0, 36.0, 38.0, 39.0], [3, 1, 0, 1, 2]),
        },
        index=vitals.index,
    )


def news2_range(vitals: pd.DataFrame) -> pd.DataFrame:
    """news2_min, news2_max and news2_missing (how many of the five measured parameters were missing)."""
    scores = subscores(vitals)
    known = scores.fillna(0).sum(axis=1).astype(int)
    missing = scores.isna().sum(axis=1).astype(int)
    return pd.DataFrame(
        {
            "news2_min": known,
            "news2_max": known + missing * MISSING_PARAMETER + UNKNOWN_CONSCIOUSNESS + UNKNOWN_OXYGEN,
            "news2_missing": missing,
        },
        index=vitals.index,
    )
