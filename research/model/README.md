# WP3 — ED deterioration model vs NEWS2 (research code)

Does a model built from emergency-department triage vitals spot the patients who deteriorate better than NEWS2?
This folder answers that on [MIMIC-IV-ED](https://physionet.org/content/mimic-iv-ed/2.2/) with one command.

**Patient data never enters this repository.** MIMIC is credentialed data under a PhysioNet data use agreement: it
stays on the researcher's computer. The code is developed and tested on a synthetic dataset in the same layout, and
every table it writes is aggregate, with counts below 10 suppressed.

## Run it

Python 3.10 or later.

```
cd research/model
pip install -r requirements.txt
python -m batonmodel demo                      # synthetic data → results/synthetic/
python -m batonmodel run --data /path/to/mimic --outcome critical --out results/critical
```

`--data` is the folder as PhysioNet downloads it: `ed/edstays.csv.gz` and `ed/triage.csv.gz` (MIMIC-IV-ED), and
`hosp/patients.csv.gz`, `hosp/admissions.csv.gz`, `icu/icustays.csv.gz` (MIMIC-IV). Plain `.csv` works too.
`data/` and `results/` are git-ignored.

| `--outcome` | Meaning | Needs |
|---|---|---|
| `critical` (default) | ICU admission within 24 h of ED arrival, or death in the ED or in hospital | icustays, admissions |
| `icu_24h` | ICU admission within 24 h of ED arrival | icustays |
| `hospital_death` | Death in the ED (disposition EXPIRED) or during the hospital admission | admissions |
| `admission` | Admitted from the ED | ED tables only |

`--quiet-below` and `--alert-at` set the WP4 thresholds (defaults 0.03 and 0.20, see below). `--with-acuity` adds the triage nurse's ESI acuity (a judgement, not a measurement). `--boots` sets the bootstrap
samples for the AUROC interval, `--seed` the split.

## What it does

- **Cohort.** One row per ED stay with a triage row, age 18 or over. Age is `anchor_age` plus the years since
  `anchor_year`.
- **Predictors.** Known at triage only: age, sex, temperature, heart rate, respiratory rate, SpO2, systolic and
  diastolic pressure, pain (0–10), arrival by ambulance or walk-in. Race is never a predictor; it is a reporting group.
- **Implausible values become missing.** RR 1–80, HR 20–300, SBP 40–300, DBP 10–200, SpO2 50–100 %, temperature
  25–45 °C (triage stores °F; it is converted).
- **NEWS2 as a range.** Triage records neither AVPU nor whether the patient is on oxygen, so the score is reported as a
  minimum (alert, on air) and a maximum (new confusion, on oxygen). A missing parameter adds 0–3 and is never counted
  as 0. SpO2 Scale 1 is assumed. The bands are the RCP 2017 chart, the same as Baton's engine.
- **Split by patient.** 70 % training, 30 % test; no patient is on both sides.
- **Models.** Logistic regression (median imputation with missing-value indicators, standardised) and histogram
  gradient boosting (handles missing values itself), against NEWS2 minimum and maximum.
- **Metrics on the test set.** AUROC with a bootstrap 95 % interval, AUPRC, Brier score, calibration slope and
  observed minus expected event rate; calibration by risk deciles; AUROC by age band, sex and race group.

## Output

| File | Holds |
|---|---|
| `summary.md` | The headline table and the reading notes |
| `metrics.csv` | Every metric for the four scores |
| `calibration.csv` | Mean predicted risk and observed rate by decile |
| `subgroups.csv` | AUROC of each score by age band, sex and race group |
| `news2_range.csv` | Observed rate by NEWS2 band (0, 1–4, 5–6, 7+), for the minimum and the maximum |
| `coefficients.csv` | Logistic regression coefficients per standard deviation |
| `advisory.csv` | WP4: stays and events in the alert, uncertain and quiet bands of each model |
| `cohort.csv` | Cohort size, event rate, missing shares, settings |

No file holds a patient-level row. A cell built on fewer than 10 people reads `<10`, and the rates or AUROCs built on
it are left empty. Rows that add up to a published total (the bands, deciles and subgroups) never have a single hidden
cell: its next-smallest neighbour is hidden too (`suppressed`), so nothing can be recovered by subtraction. A test set
with fewer than 10 events or non-events stops the run with a message instead of a table.

## WP4: when should the AI stay silent?

A simple rule decides what an AI does on screen, from the model's risk and the nurse's concern grade (Baton WP1).
It never changes NEWS2. The same rule lives in `Baton.Core.Advisory.AiAdvisory` (C#) and `batonmodel.advisory`.

| Model \ nurse concern | none | 0 not worried now | 1 mild | 2 clear / 3 serious |
|---|---|---|---|---|
| Confident high (risk ≥ alert-at) | Alert | Look again | Alert | Alert |
| Uncertain | Silent | Silent | Silent | The nurse's concern leads |
| Confident low (risk < quiet-below) | Silent | Silent | Silent | Look again |
| No model output | Silent | Silent | Silent | Silent |

MIMIC has no nurse concern, so the data can only show the model side: `advisory.csv` counts how many stays and how
many of the events fall in each band. Events in the confident-low band are the ones a silent AI would miss on its
own; choose the thresholds with that number in view.

## Tests

```
python -m pytest
```

They run on hand-written tables and on the synthetic generator; CI runs them on every push.
