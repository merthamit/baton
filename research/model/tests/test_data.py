import pandas as pd
import pytest

from batonmodel.data import OUTCOMES, load_cohort, race_group, MissingTable
from batonmodel.synthetic import write_synthetic


def write(root, folder, name, rows, gz=False):
    path = root / folder
    path.mkdir(parents=True, exist_ok=True)
    pd.DataFrame(rows).to_csv(path / (name + (".csv.gz" if gz else ".csv")), index=False)


def tiny(root, gz=False):
    write(root, "ed", "edstays", [
        dict(subject_id=1, hadm_id=101, stay_id=11, intime="2150-01-01 10:00:00", outtime="2150-01-01 14:00:00", gender="F", race="WHITE", arrival_transport="AMBULANCE", disposition="ADMITTED"),
        dict(subject_id=2, hadm_id=None, stay_id=21, intime="2150-01-02 10:00:00", outtime="2150-01-02 12:00:00", gender="M", race="BLACK/AFRICAN AMERICAN", arrival_transport="WALK IN", disposition="HOME"),
        dict(subject_id=3, hadm_id=301, stay_id=31, intime="2150-01-03 10:00:00", outtime="2150-01-03 12:00:00", gender="M", race="ASIAN - CHINESE", arrival_transport="WALK IN", disposition="ADMITTED"),
        dict(subject_id=4, hadm_id=None, stay_id=41, intime="2150-01-04 10:00:00", outtime="2150-01-04 12:00:00", gender="F", race="UNKNOWN", arrival_transport="WALK IN", disposition="HOME"),
        dict(subject_id=5, hadm_id=None, stay_id=51, intime="2150-01-05 10:00:00", outtime="2150-01-05 12:00:00", gender="F", race="WHITE", arrival_transport="WALK IN", disposition="HOME"),
        dict(subject_id=6, hadm_id=None, stay_id=61, intime="2150-01-06 10:00:00", outtime="2150-01-06 11:00:00", gender="M", race="WHITE", arrival_transport="AMBULANCE", disposition="EXPIRED"),
    ], gz)
    write(root, "ed", "triage", [
        dict(subject_id=1, stay_id=11, temperature=98.6, heartrate=120, resprate=24, o2sat=93, sbp=95, dbp=60, pain="8", acuity=2, chiefcomplaint="Dyspnea"),
        dict(subject_id=2, stay_id=21, temperature=98.2, heartrate=80, resprate=16, o2sat=99, sbp=125, dbp=80, pain="unable", acuity=4, chiefcomplaint="Ankle pain"),
        dict(subject_id=3, stay_id=31, temperature=101.0, heartrate=110, resprate=22, o2sat=95, sbp=105, dbp=65, pain="5-6", acuity=2, chiefcomplaint="Fever"),
        dict(subject_id=4, stay_id=41, temperature=98.0, heartrate=70, resprate=14, o2sat=98, sbp=118, dbp=75, pain="0", acuity=5, chiefcomplaint="Rash"),
        # subject 5 has no triage row
        dict(subject_id=6, stay_id=61, temperature=95.0, heartrate=140, resprate=30, o2sat=85, sbp=80, dbp=40, pain="unable", acuity=1, chiefcomplaint="Arrest"),
    ], gz)
    write(root, "hosp", "patients", [
        dict(subject_id=1, gender="F", anchor_age=70, anchor_year=2148, anchor_year_group="2011 - 2013", dod=None),
        dict(subject_id=2, gender="M", anchor_age=30, anchor_year=2150, anchor_year_group="2011 - 2013", dod=None),
        dict(subject_id=3, gender="M", anchor_age=55, anchor_year=2150, anchor_year_group="2011 - 2013", dod=None),
        dict(subject_id=4, gender="F", anchor_age=17, anchor_year=2150, anchor_year_group="2011 - 2013", dod=None),
        dict(subject_id=5, gender="F", anchor_age=40, anchor_year=2150, anchor_year_group="2011 - 2013", dod=None),
        dict(subject_id=6, gender="M", anchor_age=80, anchor_year=2150, anchor_year_group="2011 - 2013", dod="2150-01-06"),
    ], gz)
    write(root, "hosp", "admissions", [
        dict(subject_id=1, hadm_id=101, hospital_expire_flag=0),
        dict(subject_id=3, hadm_id=301, hospital_expire_flag=1),
    ], gz)
    write(root, "icu", "icustays", [
        dict(subject_id=1, hadm_id=101, stay_id=9001, intime="2150-01-02 09:59:00"),  # 23 h 59 min after ED arrival
        dict(subject_id=3, hadm_id=301, stay_id=9003, intime="2150-01-04 11:00:00"),  # 25 h after
    ], gz)


def test_one_row_per_adult_stay_with_a_triage_row(tmp_path):
    tiny(tmp_path)
    cohort = load_cohort(tmp_path, "admission")
    assert sorted(cohort["stay_id"]) == [11, 21, 31, 61]  # 41 is 17, 51 has no triage


def test_age_is_anchor_age_plus_years_since_anchor(tmp_path):
    tiny(tmp_path)
    cohort = load_cohort(tmp_path, "admission").set_index("stay_id")
    assert cohort.loc[11, "age"] == 72


def test_outcomes(tmp_path):
    tiny(tmp_path)
    def outcome(name):
        return load_cohort(tmp_path, name).set_index("stay_id")["outcome"].to_dict()
    assert outcome("admission") == {11: 1, 21: 0, 31: 1, 61: 0}
    assert outcome("icu_24h") == {11: 1, 21: 0, 31: 0, 61: 0}
    # 61 died in the ED: no hospital admission, but the worst outcome there is
    assert outcome("hospital_death") == {11: 0, 21: 0, 31: 1, 61: 1}
    assert outcome("critical") == {11: 1, 21: 0, 31: 1, 61: 1}
    assert set(OUTCOMES) == {"admission", "icu_24h", "hospital_death", "critical"}


def test_gzipped_files_read_the_same(tmp_path):
    tiny(tmp_path, gz=True)
    assert len(load_cohort(tmp_path, "critical")) == 4


def test_a_missing_table_says_which_file_and_why(tmp_path):
    tiny(tmp_path)
    (tmp_path / "icu" / "icustays.csv").unlink()
    with pytest.raises(MissingTable, match="icustays"):
        load_cohort(tmp_path, "icu_24h")
    assert len(load_cohort(tmp_path, "admission")) == 4  # admission needs only the ED tables and patients


def test_pain_is_numeric_or_missing_and_temperature_is_celsius(tmp_path):
    tiny(tmp_path)
    cohort = load_cohort(tmp_path, "admission").set_index("stay_id")
    assert cohort.loc[11, "pain"] == 8
    assert pd.isna(cohort.loc[21, "pain"])
    assert cohort.loc[31, "pain"] == 5.5
    assert cohort.loc[11, "temperature_c"] == pytest.approx(37.0)
    assert cohort.loc[11, "news2_min"] == 2 + 2 + 2 + 2  # RR 24, SpO2 93, SBP 95, HR 120


@pytest.mark.parametrize("raw,group", [
    ("WHITE", "White"), ("WHITE - RUSSIAN", "White"), ("BLACK/AFRICAN AMERICAN", "Black"),
    ("HISPANIC/LATINO - PUERTO RICAN", "Hispanic/Latino"), ("ASIAN - CHINESE", "Asian"),
    ("UNKNOWN", "Other/unknown"), ("PATIENT DECLINED TO ANSWER", "Other/unknown"), (None, "Other/unknown"),
])
def test_race_groups(raw, group):
    assert race_group(raw) == group


def test_the_synthetic_dataset_loads_like_the_real_one(tmp_path):
    write_synthetic(tmp_path, stays=600, seed=7)
    cohort = load_cohort(tmp_path, "critical")
    assert 450 < len(cohort) <= 600
    assert 0.03 < cohort["outcome"].mean() < 0.4
    assert cohort["subject_id"].nunique() < len(cohort)  # some patients come back


def test_the_synthetic_dataset_is_the_same_for_the_same_seed(tmp_path):
    write_synthetic(tmp_path / "a", stays=200, seed=3)
    write_synthetic(tmp_path / "b", stays=200, seed=3)
    a = pd.read_csv(tmp_path / "a" / "ed" / "triage.csv.gz")
    b = pd.read_csv(tmp_path / "b" / "ed" / "triage.csv.gz")
    pd.testing.assert_frame_equal(a, b)
