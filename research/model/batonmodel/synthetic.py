"""A synthetic dataset in the MIMIC-IV-ED / MIMIC-IV folder layout, for tests and demos. Every value is invented."""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd

RACES = ["WHITE", "BLACK/AFRICAN AMERICAN", "HISPANIC/LATINO - PUERTO RICAN", "ASIAN - CHINESE", "OTHER", "UNKNOWN"]
RACE_WEIGHTS = [0.55, 0.2, 0.09, 0.05, 0.06, 0.05]
TRANSPORT = ["WALK IN", "AMBULANCE", "OTHER", "HELICOPTER", "UNKNOWN"]


def _sigmoid(x):
    return 1.0 / (1.0 + np.exp(-x))


def write_synthetic(root: Path | str, stays: int = 20000, seed: int = 42) -> Path:
    rng = np.random.default_rng(seed)
    root = Path(root)
    n_subjects = max(1, int(stays * 0.7))

    subjects = pd.DataFrame({
        "subject_id": np.arange(10_000_001, 10_000_001 + n_subjects),
        "gender": rng.choice(["F", "M"], n_subjects),
        "anchor_age": rng.integers(18, 91, n_subjects),
        "anchor_year": rng.integers(2110, 2180, n_subjects),
        "race": rng.choice(RACES, n_subjects, p=RACE_WEIGHTS),
    })
    subjects["anchor_year_group"] = "2011 - 2013"
    subjects["dod"] = None

    pick = rng.integers(0, n_subjects, stays)
    s = subjects.iloc[pick].reset_index(drop=True)
    intime = pd.to_datetime(s["anchor_year"].astype(str) + "-01-01") + pd.to_timedelta(rng.integers(0, 365 * 24 * 60, stays), unit="m")
    age = s["anchor_age"].to_numpy()
    severity = rng.normal(0, 1, stays) + 0.015 * (age - 55)
    transport = np.where(severity + rng.normal(0, 1, stays) > 1.0, "AMBULANCE", rng.choice(TRANSPORT, stays, p=[0.75, 0.1, 0.1, 0.01, 0.04]))

    p_icu = _sigmoid(-3.6 + 1.3 * severity)
    p_death = _sigmoid(-5.0 + 1.1 * severity + 0.02 * (age - 60))
    icu = rng.random(stays) < p_icu
    death = rng.random(stays) < p_death
    admitted = icu | death | (rng.random(stays) < _sigmoid(-0.6 + 1.4 * severity))
    stay_id = np.arange(30_000_001, 30_000_001 + stays)
    hadm_id = np.where(admitted, np.arange(20_000_001, 20_000_001 + stays), np.nan)

    edstays = pd.DataFrame({
        "subject_id": s["subject_id"], "hadm_id": hadm_id, "stay_id": stay_id,
        "intime": intime.dt.strftime("%Y-%m-%d %H:%M:%S"),
        "outtime": (intime + pd.to_timedelta(rng.integers(60, 900, stays), unit="m")).dt.strftime("%Y-%m-%d %H:%M:%S"),
        "gender": s["gender"], "race": s["race"], "arrival_transport": transport,
        "disposition": np.where(admitted, "ADMITTED", rng.choice(["HOME", "LEFT WITHOUT BEING SEEN", "TRANSFER"], stays, p=[0.9, 0.05, 0.05])),
    })

    def vital(mean, spread, effect, decimals=0):
        values = mean + effect * severity + rng.normal(0, spread, stays)
        return np.round(values, decimals)

    triage = pd.DataFrame({
        "subject_id": s["subject_id"], "stay_id": stay_id,
        "temperature": vital(98.2, 0.9, 0.6, 1),
        "heartrate": vital(84, 14, 9),
        "resprate": vital(17, 2.5, 2.0),
        "o2sat": np.clip(vital(98, 1.5, -1.6), 70, 100),
        "sbp": vital(134, 20, -7),
        "dbp": vital(78, 13, -4),
        "pain": rng.choice(["0", "3", "5", "8", "10", "5-6", "unable", "uta"], stays),
        "acuity": np.clip(np.round(3 - 0.8 * severity + rng.normal(0, 0.6, stays)), 1, 5),
        "chiefcomplaint": rng.choice(["Abd pain", "Chest pain", "Dyspnea", "Fever", "Fall"], stays),
    })
    for column in ["temperature", "heartrate", "resprate", "o2sat", "sbp", "dbp"]:
        triage.loc[rng.random(stays) < 0.04, column] = np.nan
    triage.loc[rng.random(stays) < 0.003, "heartrate"] = 999  # recording errors
    triage.loc[rng.random(stays) < 0.003, "temperature"] = 0
    triage = triage[rng.random(stays) > 0.04]  # some stays have no triage row

    icu_delay = np.where(rng.random(stays) < 0.85, rng.integers(30, 20 * 60, stays), rng.integers(25 * 60, 72 * 60, stays))
    icustays = pd.DataFrame({
        "subject_id": s["subject_id"][icu], "hadm_id": hadm_id[icu], "stay_id": np.arange(icu.sum()) + 40_000_001,
        "intime": (intime[icu] + pd.to_timedelta(icu_delay[icu], unit="m")).dt.strftime("%Y-%m-%d %H:%M:%S"),
    })
    admissions = pd.DataFrame({
        "subject_id": s["subject_id"][admitted], "hadm_id": hadm_id[admitted], "hospital_expire_flag": death[admitted].astype(int),
    })

    tables = {
        "ed/edstays": edstays, "ed/triage": triage,
        "hosp/patients": subjects[["subject_id", "gender", "anchor_age", "anchor_year", "anchor_year_group", "dod"]],
        "hosp/admissions": admissions, "icu/icustays": icustays,
    }
    for name, table in tables.items():
        path = root / f"{name}.csv.gz"
        path.parent.mkdir(parents=True, exist_ok=True)
        table.to_csv(path, index=False, compression={"method": "gzip", "mtime": 0})
    return root
