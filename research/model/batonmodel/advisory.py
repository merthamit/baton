"""WP4, "when should the AI stay silent?" — the same rule as Baton.Core AiAdvisory.

A confident model speaks; an uncertain model steps back and lets a clear or serious nurse concern (grade 2–3) lead;
when the two disagree it asks for a second look; without a model output it says nothing. MIMIC has no nurse concern,
so on real data only the model side can be measured: band_table shows how many stays, and how many of the events,
fall in each band at the chosen thresholds.
"""

from __future__ import annotations

import math

import numpy as np
import pandas as pd

QUIET_BELOW = 0.03
ALERT_AT = 0.20
BANDS = ["ConfidentHigh", "Uncertain", "ConfidentLow"]


def band(risk: float | None, quiet_below: float = QUIET_BELOW, alert_at: float = ALERT_AT) -> str:
    if not 0 < quiet_below < alert_at < 1:
        raise ValueError("Thresholds must satisfy 0 < quiet_below < alert_at < 1.")
    if risk is None:
        return "None"
    if not (isinstance(risk, (int, float)) and not math.isnan(risk) and 0 <= risk <= 1):
        raise ValueError("A risk is between 0 and 1.")
    if risk >= alert_at:
        return "ConfidentHigh"
    if risk < quiet_below:
        return "ConfidentLow"
    return "Uncertain"


def decide(risk: float | None, concern: int | None, quiet_below: float = QUIET_BELOW, alert_at: float = ALERT_AT) -> str:
    if concern is not None and not 0 <= concern <= 3:
        raise ValueError("A concern grade is 0 to 3.")
    model = band(risk, quiet_below, alert_at)
    worried = concern is not None and concern >= 2
    if model == "ConfidentHigh":
        return "LookAgain" if concern == 0 else "Alert"
    if model == "Uncertain" and worried:
        return "RaiseNurseConcern"
    if model == "ConfidentLow" and worried:
        return "LookAgain"
    return "Silent"


def band_table(y, p, model: str, quiet_below: float = QUIET_BELOW, alert_at: float = ALERT_AT) -> pd.DataFrame:
    y = np.asarray(y)
    labels = np.array([band(float(v), quiet_below, alert_at) for v in np.asarray(p, dtype=float)])
    rows = []
    for name in BANDS:
        hit = labels == name
        rows.append({
            "model": model, "band": name, "quiet_below": quiet_below, "alert_at": alert_at,
            "n": int(hit.sum()), "events": int(y[hit].sum()),
            "observed_rate": float(y[hit].mean()) if hit.any() else np.nan,
            "share_of_stays": float(hit.mean()),
            "share_of_events": float(y[hit].sum() / y.sum()) if y.sum() else np.nan,
        })
    return pd.DataFrame(rows)
