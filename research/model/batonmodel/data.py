"""Builds the analysis cohort from the PhysioNet folder layout.

<root>/ed/edstays, ed/triage (MIMIC-IV-ED 2.2); hosp/patients, hosp/admissions, icu/icustays (MIMIC-IV). Each file
may be .csv or .csv.gz. One row per ED stay with a triage row and age ≥ 18; features are known at triage only.
"""

from __future__ import annotations

import re
from pathlib import Path

import numpy as np
import pandas as pd

from .news2 import clean_vitals, news2_range

# Which extra tables each outcome needs (the ED tables and patients are always read).
OUTCOMES = {
    "admission": [],
    "icu_24h": ["icu/icustays"],
    "hospital_death": ["hosp/admissions"],
    "critical": ["icu/icustays", "hosp/admissions"],
}

ICU_WINDOW = pd.Timedelta(hours=24)


class MissingTable(FileNotFoundError):
    """A table the chosen outcome needs is not in the data folder."""


def read_table(root: Path, name: str) -> pd.DataFrame:
    for suffix in (".csv.gz", ".csv"):
        path = Path(root) / (name + suffix)
        if path.exists():
            return pd.read_csv(path, low_memory=False)
    raise MissingTable(f"{name}.csv(.gz) not found under {root}: it comes from the PhysioNet download of that module.")


def race_group(raw: object) -> str:
    text = str(raw).upper() if isinstance(raw, str) else ""
    if text.startswith("WHITE") or text == "PORTUGUESE":
        return "White"
    if text.startswith("BLACK"):
        return "Black"
    if text.startswith("HISPANIC") or text.startswith("SOUTH AMERICAN"):
        return "Hispanic/Latino"
    if text.startswith("ASIAN"):
        return "Asian"
    return "Other/unknown"


def pain_score(raw: object) -> float:
    """Triage pain is free text: '8' → 8, '5-6' → 5.5; anything else, or outside 0–10, is missing."""
    numbers = [float(n) for n in re.findall(r"\d+(?:\.\d+)?", str(raw))] if raw is not None else []
    if not numbers or len(numbers) > 2 or not re.fullmatch(r"\s*\d+(?:\.\d+)?\s*(?:-\s*\d+(?:\.\d+)?\s*)?", str(raw)):
        return np.nan
    value = sum(numbers) / len(numbers)
    return value if 0 <= value <= 10 else np.nan


def age_band(age: pd.Series) -> pd.Series:
    return pd.cut(age, bins=[17, 44, 64, 79, 200], labels=["18-44", "45-64", "65-79", "80+"]).astype(str)


def load_cohort(root: Path | str, outcome: str = "critical") -> pd.DataFrame:
    if outcome not in OUTCOMES:
        raise ValueError(f"Unknown outcome {outcome!r}; choose one of {', '.join(OUTCOMES)}.")
    root = Path(root)
    stays = read_table(root, "ed/edstays")
    triage = read_table(root, "ed/triage")
    patients = read_table(root, "hosp/patients")
    extra = {name: read_table(root, name) for name in OUTCOMES[outcome]}

    stays["intime"] = pd.to_datetime(stays["intime"])
    cohort = stays.merge(triage.drop(columns=["subject_id"], errors="ignore"), on="stay_id", how="inner")
    cohort = cohort.merge(patients[["subject_id", "anchor_age", "anchor_year"]], on="subject_id", how="inner")
    cohort["age"] = cohort["anchor_age"] + (cohort["intime"].dt.year - cohort["anchor_year"])
    cohort = cohort[cohort["age"] >= 18].copy()

    vitals = clean_vitals(cohort)
    cohort = pd.concat([cohort.drop(columns=[c for c in vitals.columns if c in cohort.columns]), vitals], axis=1)
    cohort = pd.concat([cohort, news2_range(vitals)], axis=1)
    cohort["pain"] = cohort["pain"].map(pain_score)
    cohort["female"] = (cohort["gender"] == "F").astype(int)
    cohort["race_group"] = cohort["race"].map(race_group)
    cohort["age_band"] = age_band(cohort["age"])

    admitted = (cohort["disposition"] == "ADMITTED").astype(int)
    icu = pd.Series(0, index=cohort.index)
    death = pd.Series(0, index=cohort.index)
    if "icu/icustays" in extra:
        icustays = extra["icu/icustays"][["subject_id", "intime"]].rename(columns={"intime": "icu_intime"})
        icustays["icu_intime"] = pd.to_datetime(icustays["icu_intime"])
        pairs = cohort[["stay_id", "subject_id", "intime"]].merge(icustays, on="subject_id")
        delay = pairs["icu_intime"] - pairs["intime"]
        early = set(pairs.loc[(delay >= pd.Timedelta(0)) & (delay <= ICU_WINDOW), "stay_id"])
        icu = cohort["stay_id"].isin(early).astype(int)
    if "hosp/admissions" in extra:
        died = set(extra["hosp/admissions"].loc[extra["hosp/admissions"]["hospital_expire_flag"] == 1, "hadm_id"])
        death = cohort["hadm_id"].isin(died).astype(int)
    # A patient who died in the ED has no hospital admission: still the worst outcome, never a 0.
    death = (death | (cohort["disposition"] == "EXPIRED")).astype(int)

    cohort["outcome"] = {
        "admission": admitted,
        "icu_24h": icu,
        "hospital_death": death,
        "critical": (icu | death).astype(int),
    }[outcome]

    keep = [
        "subject_id", "stay_id", "age", "age_band", "female", "race_group", "arrival_transport", "acuity",
        "temperature_c", "heartrate", "resprate", "o2sat", "sbp", "dbp", "pain",
        "news2_min", "news2_max", "news2_missing", "outcome",
    ]
    return cohort[keep].reset_index(drop=True)
