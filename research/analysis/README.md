# Study analysis (R)

The analysis of Baton's study mode: from the researcher screen's CSV export to the result tables, with every test of the
analysis plan, and a power simulation for planning the sample. The plan is a draft until it is approved and registered,
before the first participant.

## Run it

R 4.3 or later:

```
install.packages(c("lme4", "lmerTest", "emmeans", "glmmTMB", "ordinal", "DHARMa", "testthat"))
cd research/analysis
Rscript run.R analyse --data study-export.csv --out results
Rscript run.R demo                                   # synthetic export → results/demo/
Rscript run.R replicate                              # the example of replication/, compared with its expected results
Rscript run.R power --n 16,20,30,40 --nsim 200 --conditions AB --cases 24
Rscript run.R power --n 72 --nsim 200 --conditions ABC --cases 72 --booklets 3 --cue-sd 0.5
Rscript run.R alarms --n 28 --nsim 200 --case-gap 0.75
Rscript tests/run.R
```

Without one of the packages only the tests that use it are left out, and they say so. `results/` is git-ignored. Real
exports stay off the repository: they are pseudonymous (participant codes) but still research data.

`replication/` is the package to publish with a paper: a data dictionary, a made-up export of 72 people, what the analysis
gives for it and a short guide.

## What it does

- **Who is analysed.** Completed participants; `--include-incomplete` adds those still in progress. Withdrawn
  participants are never analysed.
- **Arm.** Each answer's arm joins the condition and whether its cue was right: `A` (NEWS2 only, the reference),
  `B-correct`, `B-wrong` (a previous nurse's graded concern), `C-correct`, `C-wrong` (an AI alert).
- **Every test is fixed in advance** in `R/tests.R`; none is chosen or dropped by its result.

| Label | `test` | Question | Test |
|---|---|---|---|
| Primary | `main` | Does a cue change correct decisions? | `glmer`, one model per cue: `right + g_right + g_wrong + (1 \| participant) + (1 \| case) + (0 + g \| case)`, see below |
| Secondary | `worry` | …the 0–10 worry, for each expert decision? | Ordered beta regression (`glmmTMB`), `arm * expert decision` |
| | `time` | …the time to the first and the last decision? | `lmer` on log time, Satterthwaite F and t |
| | `cues` | Do the concern and the AI alert differ (A + B + C)? | Contrasts of the `decision` model |
| | `following` | Is a wrong cue's decision chosen more when it is shown? | `glmer` on the same cases, shown against screen A |
| | `confidence` | …how sure people are (1–5)? | Ordinal mixed model (`ordinal::clmm`) |
| | `ranking` | Which screen came first? | Three screens: Friedman, then paired Wilcoxon. Two: exact sign test |
| | `perceived` | Did the cues seem more accurate than they were? | Wilcoxon signed rank |
| Robustness | `decision` | …with all cases together, not kept apart by kind | `glmer`: `arm + (1 \| participant) + (1 \| case)`; likelihood-ratio test of the arm, each cued arm against A, spread of people and cases, marginal and conditional R² |
| | `case_type` | …with a cue's effect the same in every case | The primary model without its random slope |
| | `order` | …with case order and the previous screen in the model | The primary model plus both |
| | `long` | …without answers over 5 minutes | The primary model |
| | `people` | …per person | Paired Wilcoxon signed rank |
| | `residuals` | Does the primary model fit? | Simulated residuals (`DHARMa`), one model per cue |
| Assumptions | `assumptions` | Do the assumptions of the other tests hold? | Shapiro-Wilk, Spearman, proportional odds, symmetry; their dots go to `checks.csv` and the report draws them |
| | `time_people`, `signs`, `confidence_mean`, `worry_mean` | The same questions without those assumptions | Wilcoxon on each person's median time, sign tests, linear mixed models of the 1–5 and 0–10 answers |
| Exploratory | `experience`, `trust` | Does experience (over 10 years) or trust in AI change a cue's effect? | Interaction with the arm, in the `decision` model |
| | `carryover` | Is the next decision worse after a wrong cue than after a right one? | `glmer`: `arm + last cue + (1 \| participant) + (1 \| case)`, cases before the first cue left out |
| | `halves` | Does a cue's effect change from the first to the second half? | The primary model with each effect split by half; `change` is the ratio of the two odds ratios |
| Described | `reliance` | How often was a wrong cue followed and a right one rejected, and the same decision without the cue? | None: shares with an interval from drawing people again |
| | `info` | How often was "What is NEWS2?" opened? | None |
| | `forms`, `changes` | SUS, raw NASA-TLX, changed decisions | None: each is asked once, or is rare |

- **The primary test.** Each cue has its own model, on the answers given with that cue and on screen A. `right` says whether
  the case's cue is the right kind, `g` whether the cue was shown, `g_right = g × right`, `g_wrong = g × (1 − right)`. So a
  cue is compared with screen A on cases of the same kind, and `(0 + g | case)` lets its effect differ from case to case. The
  tests are `g_right` and `g_wrong`; with three screens Holm covers the four comparisons of both cues together.
- **Following a wrong cue.** The share that followed is not enough: the nurse might have chosen that decision anyway. So
  the same cases are compared with and without the cue. An answer on screen A takes the cue its case carries from the
  rows where it was shown.
- **Holm** corrects p within each test's own comparisons (and each ranking question, and the first and the last time
  apart). Both p values are written. Intervals are 95 % and not corrected. A comparison that cannot be computed still
  counts in the correction.
- **p ≥ 0.05 is never "no difference"**; the report calls it unclear.
- **At least six people.** Below that no test runs and each says so. A model that cannot be fitted, or a group where
  everybody gave the same answer, is "not computed" with its reason, and the other tests go on.
- **Second analyses are fixed in advance.** The four tests without the assumptions always run and are always shown, whatever
  the checks say; a check never chooses which result is reported.
- **Free text** (how the information was used, comments) is read but never written to the output. Read it in the
  export, and check it for names before quoting it.
- **Fit problems are reported.** Every warning and a singular fit (a random-effect variance estimated as 0) appear in
  the `detail` column. With 16–20 people they are likely; read the intervals.
- **Invented data is marked** in the summary, when the export comes from the simulation or from a server with
  `Baton:StudyMadeUp=true`.

| File | Holds |
|---|---|
| `summary.md` | Every test in readable tables, with the R and package versions |
| `tests.csv` | One row per comparison: label, effect, interval, statistic, raw and Holm p, or why it was not computed |
| `accuracy.csv` | Answers, correct, accuracy and mean confidence by arm |
| `checks.csv` | The dots of the assumption charts: which check, which part, x, y and the interval |
| `models.csv` | Coefficients of the primary model of each cue, intercept included |
| `wrong_cue.csv` | Wrong-cue answers and how many followed the cue, by cue type |
| `unanswered.csv` | Cases given out, answered and left blank, by screen and by whether the person finished |
| `rt.csv` | Decision time median and quartiles by arm |
| `worry.csv` | Mean worry and the share of changed decisions by arm |
| `screens.csv` | Mean rank and first places of each screen, per question |
| `perceived.csv` | How often each cue seemed right and how often it was |
| `profile.csv` | Participants per answer of each background question, never crossed |
| `questionnaires.csv` | SUS and raw NASA-TLX: participants, mean, SD |

No output names a participant.

## Power simulation

`power` repeats "simulate a study, run the primary test" and counts how often each effect is found (Holm-corrected
p < 0.05 in the right direction; the `_raw` columns are without the correction). The assumptions can be changed in
`R/power.R`: accuracy in arm A 65 %, odds ratio 2 for a right cue and 0.5 for a wrong one, participant SD 0.5 and case SD
0.8 on the logit scale, half of the cues wrong, conditions rotated across cases. These are planning guesses, not findings.

24 cases, 1000 simulated studies a row, each cell a right cue / a wrong cue. Holm covers two comparisons with two screens and
four with three. In the last column the cue's effect also differs from case to case (`cue_sd` 0.5), which costs power:

| Screens | Participants | Same effect in every case | Effect differs between cases |
|---|---|---|---|
| A + B + C | 48 | 74 % / 80 % | |
| **A + B + C** | **60** | **85 % / 89 %** | **67 % / 74 %** |
| A + B + C | 72 | 91 % / 95 % | |
| A + B | 32 | 81 % / 84 % | |
| A + B | 36 | 84 % / 87 % | 72 % / 74 % |
| A + B | 40 | 88 % / 93 % | |
| A + B | 48 | 94 % / 95 % | 80 % / 83 % |

What limits the study in the last column is the number of cases, not only of people. With 72 cases in three booklets
(`--cases 72 --booklets 3`) everyone still answers 24, but the result rests on three times as many cases. Same
assumptions, A + B + C, 1000 simulated studies a row:

| Participants | Same effect in every case | Effect differs between cases |
|---|---|---|
| 60 | 86 % / 89 % | 75 % / 83 % |
| **72** | **91 % / 95 %** | **86 % / 89 %** |
| 84 | | 91 % / 95 % |

The draft plan is this design: 72 people on three screens, 72 cases, 24 each. If they cannot be found, it changes to A + B
with 36 people, before the first participant and never after.

## False alarms

`alarms` simulates studies in which no cue does anything and counts how often a test still finds an effect after Holm. It
should stay near 5 %.

Each case's cue is always right or always wrong. When the two kinds of case are not equally hard, `decision` puts part of that
difference down to the cue; `case_type` does not, because it compares cases of one kind only. When the cue's effect differs
from case to case, both find effects too often, because a few cases can carry one. This is why `main` does both: it keeps the
kinds apart and gives the effect a random slope over cases. At least one false alarm, A + B, 36 participants, 24 cases, 1000
studies a row:

| The cases | `decision` | `case_type` | `main` |
|---|---|---|---|
| As the models assume | 5.0 % | 4.8 % | 4.2 % |
| Right-cue cases easier by 1.5 on the logit scale | 17.3 % | 6.4 % | 5.1 % |
| The cue's effect differs between cases (SD 0.5) | 12.2 % | 12.5 % | 7.8 % |
| Both | 19.4 % | 12.8 % | 6.9 % |

So `main` is nearest to 5 %, though still a little above it when effects differ between cases. In the planned design (72
participants, A + B + C, 72 cases in three booklets) it stays there: 5.3 % as the models assume and 5.5 % when the cue's
effect differs between cases.


The other tests were tried in the planned design too, 150 simulated studies without any effect (SE about 2 points): raw p below
0.05 in 3 to 6 % of the comparisons of each test that compares screens or people. `perceived` is not in this: the simulation
always puts a gap of 5 points there. Of the checks, `residuals` is the one to know about: its uniformity check warns in about 15 %
of studies although the model is the one that made the data, so a lone warning there means little. With effects put in (odds ratios
2 and 0.5, 150 studies) `main` found medians of 2.01 and 2.06 for right cues and 0.49 and 0.47 for wrong ones; the 95 % intervals
held the true value in 90 to 95 % of studies.