# Replication package

Everything needed to repeat the analysis, apart from the participants' answers.

| File | What it is |
|---|---|
| `../run.R`, `../R/` | The whole analysis, the power simulation and the false-alarm simulation |
| `data-dictionary.csv` | Every column and every questionnaire item of the export, with its values and meaning |
| `example-export.csv` | A **made-up** export of 72 participants in the planned design. No person answered it; its numbers are not a finding |
| `expected/` | What the analysis gives for the made-up export |

## Check that your computer gives the same numbers

R 4.3 or later, from `research/analysis`:

```
install.packages(c("lme4", "lmerTest", "emmeans", "glmmTMB", "ordinal", "DHARMa"))
Rscript run.R replicate
```

It analyses `example-export.csv`, compares each estimate and p value with `expected/tests.csv` and says which differ. The
expected tables come from R 4.6.2 with lme4 2.1.0, lmerTest 3.2.1, emmeans 2.0.5, glmmTMB 1.1.15.2, ordinal 2026.7.26 and
DHARMa 0.5.1.

## Repeat the study's own results

```
Rscript run.R analyse --data <the study's export>.csv --out results
```

The export is the one file of the researcher screen (Report, Download CSV). It holds codes, not names, but it is still
research data: it is shared only as the consent text and the ethics approval allow. Read `how_used` and `comments` first;
people sometimes write a name there.

## What is not here, and why

- **The cases and the cues.** A nurse who read them could not take part. They can be added once the last participant is done.
- **The experts' answers** and **real exports**, for the same reason and because they are research data.

To collect new data with other cases, write a case file like `src/Baton.Api/Study/sample-study.json` and start Baton with
`Baton:StudyFile`.
