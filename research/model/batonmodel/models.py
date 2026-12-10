"""The two models and the patient-level split."""

from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import GroupShuffleSplit
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

VITALS = ["temperature_c", "heartrate", "resprate", "o2sat", "sbp", "dbp", "pain"]
TRANSPORT = ["AMBULANCE", "WALK IN"]  # everything else is the reference group


def patient_split(cohort: pd.DataFrame, test_size: float = 0.3, seed: int = 42) -> tuple[np.ndarray, np.ndarray]:
    splitter = GroupShuffleSplit(n_splits=1, test_size=test_size, random_state=seed)
    train, test = next(splitter.split(cohort, groups=cohort["subject_id"]))
    return cohort.index[train].to_numpy(), cohort.index[test].to_numpy()


def features(cohort: pd.DataFrame, with_acuity: bool = False) -> pd.DataFrame:
    """Triage-time predictors only. Race is never one: it is a reporting group."""
    x = cohort[["age", "female", *VITALS]].astype(float).copy()
    for mode in TRANSPORT:
        x["arrival_" + mode.lower().replace(" ", "_")] = (cohort["arrival_transport"] == mode).astype(float)
    if with_acuity:
        x["acuity"] = pd.to_numeric(cohort["acuity"], errors="coerce")
    return x


def logistic_regression():
    return make_pipeline(SimpleImputer(strategy="median", add_indicator=True), StandardScaler(), LogisticRegression(max_iter=2000))


def gradient_boosting(seed: int = 42):
    # Early stopping on a validation set we pass in (split by patient), never on its own split by stay.
    return HistGradientBoostingClassifier(max_iter=500, learning_rate=0.05, early_stopping=True, n_iter_no_change=20, random_state=seed)


def coefficients(model, columns: list[str]) -> pd.DataFrame:
    names = model[:-1].get_feature_names_out(columns)
    coef = model[-1].coef_[0]
    return pd.DataFrame({"feature": names, "coefficient_per_sd": coef, "odds_ratio_per_sd": np.exp(coef)}).sort_values("coefficient_per_sd", key=abs, ascending=False)
