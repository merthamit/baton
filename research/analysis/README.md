# Study analysis (R)

The analysis of Baton's study mode: from the researcher screen's CSV export to the result tables, with the
preregistered mixed-effects model, and a power simulation for planning the sample.

## Run it

R 4.3 or later with `lme4` (and `testthat` for the tests):

```
install.packages(c("lme4", "testthat"))
cd research/analysis
Rscript run.R analyse --data study-export.csv --out results
Rscript run.R demo                                   # synthetic export → results/demo/
Rscript run.R power --n 16,20,30,40 --nsim 200 --conditions AB --cases 12
Rscript tests/run.R
```

`results/` is git-ignored. Real exports stay off the repository: they are pseudonymous (participant codes) but still
research data.

## What it does

- **Who is analysed.** Completed participants; `--include-incomplete` adds those still in progress. Withdrawn
  participants are never analysed.
- **Arm.** Each answer's arm joins the condition and whether its cue was right: `A` (NEWS2 only, the reference),
  `B-correct`, `B-wrong` (a previous nurse's graded concern), `C-correct`, `C-wrong` (an AI alert).
- **Primary model.** Mixed-effects logistic regression, `is_correct ~ arm + (1 | participant) + (1 | case)`, fitted
  with `lme4::glmer`. Odds ratios against arm A with Wald 95 % intervals. A right cue should raise accuracy, a wrong
  one lower it.
- **Secondary.** How often a wrong cue was followed, by cue type; decision time (log scale, `lmer`, reported as a
  time ratio against A); confidence by arm; worry about the patient (0–10) and how often the first decision was
  changed, by arm (descriptive; no model is fixed for worry yet); SUS and raw NASA-TLX, asked once at the end, so they
  describe the whole session and do not compare the arms.
- **The participants' comparison.** Ranks of the screens (most useful, fastest, preferred) and how often each cue
  seemed right, next to how often it was.
- **Free text** (how the information was used, comments) is read but never written to the output. Read it in the
  export, and check it for names before quoting it.
- **Fit problems are reported.** Every warning and a singular fit (a random-effect variance estimated as 0) appear in
  the `notes` column and in the summary. With 16–20 people they are likely; read the intervals.

| File | Holds |
|---|---|
| `summary.md` | Accuracy by arm, the primary model, wrong-cue following, questionnaires |
| `accuracy.csv` | Answers, correct, accuracy and mean confidence by arm |
| `models.csv` | Primary model: estimate, odds ratio, interval, p, fit notes |
| `wrong_cue.csv` | Wrong-cue answers and how many followed the cue, by cue type |
| `rt.csv` | Decision time median and quartiles by arm, with the model's time ratio |
| `worry.csv` | Mean worry and the share of changed decisions by arm |
| `screens.csv` | Mean rank and first places of each screen, per question |
| `perceived.csv` | How often each cue seemed right and how often it was |
| `profile.csv` | Participants per answer of each background question, never crossed |
| `questionnaires.csv` | SUS and raw NASA-TLX: participants, mean, SD |

No output names a participant.

## Power simulation

`power` repeats "simulate a study, fit the primary model" and counts how often each effect is found (p < 0.05 in
the right direction). The assumptions are printed with every result and can be changed in `R/power.R`: accuracy in
arm A 65 %, odds ratio 2 for a right cue and 0.5 for a wrong one, participant SD 0.5 and case SD 0.8 on the logit
scale, 12 cases, half of the cues wrong, conditions rotated across cases. These are planning guesses, not findings.
