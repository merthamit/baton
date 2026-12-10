"""Discrimination, calibration and the small-cell rule for anything that leaves the researcher's computer."""

from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, brier_score_loss, roc_auc_score

# PhysioNet credentialed-data guidance: never publish a cell built on fewer than 10 people.
SMALL_CELL = 10


def auroc_ci(y, score, boots: int = 200, seed: int = 42) -> tuple[float, float, float]:
    y = np.asarray(y)
    score = np.asarray(score, dtype=float)
    point = float(roc_auc_score(y, score))
    rng = np.random.default_rng(seed)
    values = []
    for _ in range(boots):
        idx = rng.integers(0, len(y), len(y))
        if y[idx].min() != y[idx].max():
            values.append(roc_auc_score(y[idx], score[idx]))
    if not values:
        return point, np.nan, np.nan
    low, high = np.percentile(values, [2.5, 97.5])
    return point, float(min(low, point)), float(max(high, point))


def _unpenalised_logistic() -> LogisticRegression:
    """scikit-learn 1.10 removed penalty=None and replaced C with alpha (= 1/C); pick what this version takes."""
    if "alpha" in LogisticRegression().get_params():
        return LogisticRegression(alpha=1e-12, max_iter=1000)
    return LogisticRegression(C=1e12, max_iter=1000)


def calibration(y, p) -> dict[str, float]:
    """Observed minus expected event rate, and the slope of a logistic recalibration on logit(p) (1 is ideal)."""
    y = np.asarray(y)
    p = np.clip(np.asarray(p, dtype=float), 1e-6, 1 - 1e-6)
    logit = np.log(p / (1 - p)).reshape(-1, 1)
    slope = _unpenalised_logistic().fit(logit, y).coef_[0, 0]
    return {"observed_minus_expected": float(y.mean() - p.mean()), "calibration_slope": float(slope), "brier": float(brier_score_loss(y, p))}


def discrimination(y, score, boots: int, seed: int) -> dict[str, float]:
    point, low, high = auroc_ci(y, score, boots, seed)
    return {"auroc": point, "auroc_low": low, "auroc_high": high, "auprc": float(average_precision_score(y, score))}


def calibration_table(y, p, model: str, bins: int = 10) -> pd.DataFrame:
    frame = pd.DataFrame({"y": np.asarray(y), "p": np.asarray(p, dtype=float)})
    frame["bin"] = pd.qcut(frame["p"].rank(method="first"), bins, labels=False)
    table = frame.groupby("bin").agg(n=("y", "size"), events=("y", "sum"), mean_predicted=("p", "mean"), observed_rate=("y", "mean")).reset_index()
    table.insert(0, "model", model)
    table["bin"] = table["bin"] + 1
    return table


def suppress(table: pd.DataFrame, counts: list[str], derived: list[str], group: str | None = None) -> pd.DataFrame:
    """Applies the small-cell rule; counts become text.

    A row is flagged when n, events or non-events is below SMALL_CELL: its derived values go, its events are hidden
    and any count below SMALL_CELL reads "<10". The rows of a `group` add up to a total published elsewhere, so a
    column with a single hidden cell in a group also hides its next-smallest cell ("suppressed"), and that row loses
    its derived values too.
    """
    out = table.reset_index(drop=True).copy()
    values = {c: out[c].astype(int) for c in counts}
    flagged = pd.Series(False, index=out.index)
    for column in counts:
        flagged |= values[column] < SMALL_CELL
    if "n" in counts and "events" in counts:
        flagged |= (values["n"] - values["events"]) < SMALL_CELL

    hidden = {c: values[c] < SMALL_CELL for c in counts}
    if "events" in hidden:
        hidden["events"] = hidden["events"] | flagged

    groups = [out.index] if group is None else [rows.index for _, rows in out.groupby(group, sort=False)]
    if group is not None:
        for rows in groups:
            for column in counts:
                if hidden[column][rows].sum() == 1:
                    visible = values[column][rows][~hidden[column][rows]]
                    if len(visible):
                        partner = visible.idxmin()
                        hidden[column][partner] = True
                        flagged[partner] = True
                        if column == "n" and "events" in hidden:
                            hidden["events"][partner] = True
        # Hiding a partner's events can leave its own column with a single hidden cell: one more pass settles it.
        for rows in groups:
            for column in counts:
                if hidden[column][rows].sum() == 1:
                    visible = values[column][rows][~hidden[column][rows]]
                    if len(visible):
                        partner = visible.idxmin()
                        hidden[column][partner] = True
                        flagged[partner] = True

    for column in derived:
        out[column] = out[column].astype(float)
        out.loc[flagged, column] = np.nan
    for column in counts:
        text = values[column].astype(str)
        text[hidden[column]] = "suppressed"
        text[values[column] < SMALL_CELL] = f"<{SMALL_CELL}"
        out[column] = text
    return out
