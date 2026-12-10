"""One call from the data folder to the shareable result tables."""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd

from . import __version__
from .advisory import ALERT_AT, QUIET_BELOW, band_table
from .data import load_cohort
from .evaluate import SMALL_CELL, calibration, calibration_table, discrimination, suppress
from .models import coefficients, features, gradient_boosting, logistic_regression, patient_split

METRIC_VALUES = ["auroc", "auroc_low", "auroc_high", "auprc", "brier", "calibration_slope", "observed_minus_expected"]


class TooFewEvents(ValueError):
    """The test set has too few events or non-events to estimate anything (and to publish under the small-cell rule)."""


GROUPS = {"age_band": "Age band", "gender": "Gender", "race_group": "Race group"}


def _band(score: pd.Series) -> pd.Series:
    return pd.cut(score, bins=[-1, 0, 4, 6, 100], labels=["0", "1-4", "5-6", "7+"]).astype(str)


def run(
    data: Path | str,
    out: Path | str,
    outcome: str = "critical",
    boots: int = 200,
    seed: int = 42,
    with_acuity: bool = False,
    quiet_below: float = QUIET_BELOW,
    alert_at: float = ALERT_AT,
) -> Path:
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    cohort = load_cohort(data, outcome)
    cohort["gender"] = np.where(cohort["female"] == 1, "Female", "Male")
    train, test = patient_split(cohort, seed=seed)
    x = features(cohort, with_acuity)
    y = cohort["outcome"].to_numpy()

    lr = logistic_regression().fit(x.loc[train], y[train])
    fit, val = patient_split(cohort.loc[train], test_size=0.15, seed=seed)
    gb = gradient_boosting(seed).fit(x.loc[fit], y[fit], X_val=x.loc[val], y_val=y[val])
    scores = {
        "NEWS2 (min)": (cohort.loc[test, "news2_min"].to_numpy(float), False),
        "NEWS2 (max)": (cohort.loc[test, "news2_max"].to_numpy(float), False),
        "Logistic regression": (lr.predict_proba(x.loc[test])[:, 1], True),
        "Gradient boosting": (gb.predict_proba(x.loc[test])[:, 1], True),
    }
    y_test = y[test]
    if y_test.sum() < SMALL_CELL or (len(y_test) - y_test.sum()) < SMALL_CELL or y[train].min() == y[train].max():
        raise TooFewEvents(
            f"The test set has {int(y_test.sum())} events in {len(y_test)} stays; at least {SMALL_CELL} events and "
            f"{SMALL_CELL} non-events are needed. Use more data or a more common outcome."
        )

    rows, calib, advisory = [], [], []
    for name, (score, is_probability) in scores.items():
        row = {"model": name, "n": len(y_test), "events": int(y_test.sum()), **discrimination(y_test, score, boots, seed)}
        row.update(calibration(y_test, score) if is_probability else {"observed_minus_expected": np.nan, "calibration_slope": np.nan, "brier": np.nan})
        rows.append(row)
        if is_probability:
            calib.append(calibration_table(y_test, score, name))
            advisory.append(band_table(y_test, score, name, quiet_below, alert_at))
    metrics = suppress(pd.DataFrame(rows), ["n", "events"], METRIC_VALUES)
    metrics.to_csv(out / "metrics.csv", index=False)
    suppress(pd.concat(calib), ["n", "events"], ["mean_predicted", "observed_rate"], group="model").to_csv(out / "calibration.csv", index=False)

    suppress(pd.concat(advisory), ["n", "events"], ["observed_rate", "share_of_stays", "share_of_events"], group="model").to_csv(out / "advisory.csv", index=False)

    test_frame = cohort.loc[test].reset_index(drop=True)
    sub = []
    for column, label in GROUPS.items():
        for value, part in test_frame.groupby(column):
            idx = part.index.to_numpy()
            row = {"grouping": label, "group": value, "n": len(idx), "events": int(y_test[idx].sum())}
            for name, (score, _) in scores.items():
                ok = 0 < row["events"] < row["n"]
                row[f"auroc {name}"] = discrimination(y_test[idx], score[idx], 0, seed)["auroc"] if ok else np.nan
            sub.append(row)
    sub = pd.DataFrame(sub)
    suppress(sub, ["n", "events"], [c for c in sub.columns if c.startswith("auroc")], group="grouping").to_csv(out / "subgroups.csv", index=False)

    bands = []
    for score in ["news2_min", "news2_max"]:
        grouped = cohort.groupby(_band(cohort[score]))["outcome"].agg(n="size", events="sum", observed_rate="mean").reset_index(names="band")
        grouped.insert(0, "score", "NEWS2 (min)" if score == "news2_min" else "NEWS2 (max)")
        bands.append(grouped)
    suppress(pd.concat(bands), ["n", "events"], ["observed_rate"], group="score").to_csv(out / "news2_range.csv", index=False)

    coefficients(lr, list(x.columns)).to_csv(out / "coefficients.csv", index=False)

    describe = {
        "outcome": outcome,
        "stays": len(cohort),
        "patients": cohort["subject_id"].nunique(),
        "events": int(y.sum()),
        "event_rate": round(float(y.mean()), 4),
        "train_stays": len(train),
        "test_stays": len(test),
        "age_median": float(cohort["age"].median()),
        "female_share": round(float(cohort["female"].mean()), 4),
        "any_news2_parameter_missing_share": round(float((cohort["news2_missing"] > 0).mean()), 4),
        **{f"missing_share_{c}": round(float(cohort[c].isna().mean()), 4) for c in ["temperature_c", "heartrate", "resprate", "o2sat", "sbp", "pain"]},
        "with_acuity": with_acuity,
        "advisory_quiet_below": quiet_below,
        "advisory_alert_at": alert_at,
        "seed": seed,
        "bootstrap_samples": boots,
        "package_version": __version__,
    }
    pd.DataFrame({"item": list(describe), "value": list(describe.values())}).to_csv(out / "cohort.csv", index=False)

    lines = [
        f"# Baton WP3 results — outcome: {outcome}",
        "",
        f"{describe['stays']} ED stays of {describe['patients']} patients; event rate {describe['event_rate']:.1%}. "
        f"Split by patient: {describe['train_stays']} training, {describe['test_stays']} test stays.",
        "",
        "| Model | AUROC (95% CI) | AUPRC | Brier | Calibration slope | Observed − expected |",
        "|---|---|---|---|---|---|",
    ]
    for _, r in metrics.iterrows():
        def f(v, d=3):
            return "—" if pd.isna(v) else f"{v:.{d}f}"
        lines.append(f"| {r['model']} | {f(r['auroc'])} ({f(r['auroc_low'])}–{f(r['auroc_high'])}) | {f(r['auprc'])} | {f(r['brier'])} | {f(r['calibration_slope'], 2)} | {f(r['observed_minus_expected'])} |")
    lines += [
        "",
        "NEWS2 is a range: triage has no AVPU or oxygen field, so the minimum assumes alert on air and the maximum new "
        "confusion on oxygen; a missing parameter adds 0–3. NEWS2 is a score, not a probability, so it has no Brier or "
        "calibration values.",
        f"advisory.csv: the WP4 bands at quiet below {quiet_below:g} and alert at {alert_at:g} — how many stays and "
        "events fall where the model would alert, step back, or stay quiet.",
        f"Every count below {SMALL_CELL} is shown as <{SMALL_CELL} and the values built on it are left out. "
        "No file here holds patient-level data.",
    ]
    (out / "summary.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    return out
