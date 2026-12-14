# Baton

**See the deteriorating patient early. Hand over the shift without losing anything.**

> [!WARNING]
> **Baton is not a medical device and must not be used in clinical care.**
> It is a portfolio and research project. It runs on **synthetic (fake) patient data only**.
> No real patient data is used, stored or accepted. Nothing here is medical advice.

<!-- TODO(author): rewrite this story in your own words with one real (anonymised) memory from your placements. Do not keep any sentence that is not true for you. -->

## Why I am building this

I studied nursing and spent two years on clinical placements in a hospital before I moved into
software. On the ward, the hard part was rarely calculating an early warning score. The hard part
was everything after the number: who saw it, who came to look, what was decided, and whether that
story survived the shift change.

Baton is the tool I wished we had: a ward board that shows *why* a patient's score is rising,
records the chain of response around it, lets a nurse say "I am worried about this patient" even
when the numbers look fine, and drafts a handover where every sentence points back to its source.

## What it does (planned)

| Module | What it does |
|---|---|
| **NEWS2 engine** | Calculates the National Early Warning Score 2 exactly as published by the Royal College of Physicians (2017). Pure, versioned function; every band boundary is tested. SpO2 Scale 2 only with a recorded clinical decision. |
| **Ward board** | Bed-by-bed nurse cards: score with shape, risk words and trend (colour is never the only signal), the parameters raising it, concern flag, who was called and how long they have been waited for, and the next observation or how late it is. Patient view with the NEWS2 chart, events and every observation set. English and Turkish. |
| **Escalation chain** | Concern → called → arrived → assessed → plan, time-stamped and stored in FHIR. Response targets from NEWS2 guidance (60 min for 5–6 or a single 3, 30 min for 7+, configurable); when a target passes, Baton suggests the next tier but never calls anyone. Patients and families can raise a concern too. |
| **SBAR handover** | Rule-based handover built from FHIR data, sickest patient first. Every sentence links to its source, gaps are named instead of filled in, and the incoming nurse's confirmation stores it as a FHIR document. |

Status: **in development.** Done so far: NEWS2 engine, FHIR reading/writing, synthetic ward generator, FHIR server, API, the ward board and the escalation chain, with a Try mode where you play the nurse, the SBAR handover, a live board, and a shift mode with bedside entry and a
doctor screen that acknowledges and answers calls.

## How the score is calculated

`Baton.Core` implements NEWS2 as a pure, versioned function (`News2Calculator.Calculate`,
algorithm version `RCP-NEWS2-2017`). Every band boundary of the RCP chart has its own test.

- **Seven parameters:** respiration rate, SpO2 (Scale 1 or Scale 2), air or oxygen, systolic blood
  pressure, pulse, consciousness (ACVPU) and temperature. Total 0–20.
- **Four risk levels and five responses:** total 0 (routine, at least 12-hourly) · 1–4 (ward-based
  response, at least 4–6-hourly) · a score of 3 in any single parameter (urgent ward-based response,
  at least hourly) · 5–6 (urgent response, at least hourly) · 7 or more (emergency response,
  continuous monitoring).
- **Missing data is never scored as zero.** If any parameter is missing or impossible, there is no
  total; the result lists what is missing, still shows any parameter that already scores 3, and
  gives a `MinimumTotal` (the sum of what could be scored; the real score can only be higher).
  Room air is never assumed.
- **SpO2 Scale 2** is only used with a recorded clinical decision (who and when). Without one,
  SpO2 is not scored; Baton never falls back to Scale 1 silently.
- **Confusion** scores 3 when new or when its onset is unknown, and 0 when known to be chronic.
- **Temperature** is rounded to one decimal (half up) before scoring, and the rounding is noted.

## FHIR

`Baton.Fhir` connects the engine to HL7 FHIR R4 (Firely .NET SDK):

- **Reading:** LOINC-coded vital-sign Observations (respiratory rate 9279-1, SpO2 59408-5/2708-6,
  systolic 8480-6 or the 85354-9 panel, heart rate 8867-4, body temperature 8310-5, oxygen flow 3151-8
  or inspired oxygen 3150-0, consciousness 67775-7/80288-4). For each parameter the most recent reading
  decides. If it cannot be used (no full time, in the future, stale, not measured, inexact, unknown unit,
  conflicting readings at the same time) the parameter stays empty with a note; an older reading is never
  used instead, and room air is never assumed.
- **Writing:** one NEWS2 Observation (SNOMED CT 1104051000000101) with the total in `valueQuantity`, the
  seven sub-scores in `component` (SNOMED CT sub-score codes) and the source readings in
  `derivedFrom`. Sources must belong to the same patient.
- **Escalation chain:** a nurse's concern is a `Flag`, a patient's or family's concern a `Communication`, each call a
  `Task` (status follows the chain; the response target in `restriction.period.end`, the NEWS2 Observation as its
  `focus`), and every resource has a `Provenance` (who, when).
- **Handover:** a confirmed SBAR is a document `Bundle`: the `Composition` first (LOINC 28651-8, the outgoing nurse as
  author, the incoming nurse as `professional` attester, one section per SBAR part with its sources as entries), then
  every resource it references as it stood at the handover moment. A `Provenance` beside it records Baton as the
  draft's assembler.
- **Validation:** every generated example passes the Firely validator in the tests and the official HL7
  validator in CI.

## Run locally

Needs the .NET 10 SDK. Docker is only needed for the FHIR server.

```bash
dotnet test                                   # all tests (the HAPI test runs only with BATON_FHIR_URL set)

# API on the generated in-memory ward, no Docker needed
dotnet run --project src/Baton.Api --launch-profile inmemory
curl "http://localhost:5188/api/ward?at=2026-11-23T23:30:00+03:00"

# Real FHIR server: HAPI FHIR on PostgreSQL (limited to 1.5 CPUs / 1.5 GB; takes about a minute to start)
docker compose up -d
dotnet run --project src/Baton.Scenarios.Cli -- load --fhir http://localhost:8080/fhir --seed 42
dotnet run --project src/Baton.Api --launch-profile hapi
BATON_FHIR_URL=http://localhost:8080/fhir dotnet test --filter HapiIntegrationTests
docker compose stop                           # free the CPU and memory when you are done
```

Endpoints: `GET /health` (shows the data source), `GET /api/ward?at=…`, `GET /api/patients/{id}?at=…`.
`at` must include a time zone offset. All data is synthetic. The in-memory source also takes `Baton:Beds` (1–30,
default 8) and `Baton:TreatmentDelayHours` (default 0), for example `Baton__Beds=30`. Response targets:
`Baton:MediumTargetMinutes` (60) and `Baton:HighTargetMinutes` (30).

## Run the board

Needs Node 22. Start the API (in-memory profile above), then:

```bash
cd web
npm ci
npm run dev        # http://localhost:5173, proxies /api to the API on port 5188
npm test           # component tests (Vitest)
```

**Try mode** (in-memory data only): choose a bed, press *Try* and you are the nurse from that moment. Raise a concern,
call a doctor (on-call, senior or critical care), record the assessment and plan; each action asks you to confirm the
patient and bed. The doctor's arrival is simulated, and a late call delays treatment so the patient gets worse on the
chart (calling earlier than the scenario does not make them better than its timely course). Endpoints: `POST /api/try`,
`POST /api/try/{id}/actions`, `DELETE /api/try/{id}`, and `?try={id}` on the ward and patient endpoints.

**Shift mode** (in-memory data only): press *Shift* to run your own private copy of the ward from the board's moment,
with the ward clock running at 1×, 10× or 60× real time. From then on nothing happens unless you do it: beds fall due
and go overdue, while each patient keeps changing underneath. As the nurse, open a bed and *Enter observations*:
*Measure now* fills in what the monitor reads, you check and correct it, and the NEWS2 score (from the same .NET engine)
updates as you type. After saving you see the clinical response, when the next set is due and a *Call* button for the
suggested tier. A set that could not be taken is recorded with its reason (asleep, declined, off the ward, equipment
unavailable, end-of-life care, or "no reading could be obtained", which needs an immediate response). Open the doctor
screen in a second tab (the link is in the shift banner): the called clinician acknowledges the call, arrives, records
the assessment and the plan, each stamped with the ward clock, and the nurse's board updates live. Treatment starts
only after the doctor's real arrival in the shift, so a call left unanswered keeps the patient getting worse. Endpoints:
`POST /api/shift`, `GET|DELETE /api/shift/{id}`, `PUT /api/shift/{id}/speed`, `GET /api/shift/{id}/patients/{patientId}/measure`,
`POST /api/shift/{id}/observations`, `POST /api/shift/{id}/not-done`, `POST /api/shift/{id}/actions`,
`GET /api/shift/{id}/calls`, `POST /api/news2` (score preview, nothing stored), and `?shift={id}` on the ward, patient,
handover and live endpoints.

**Handover** (*Board | Handover* in the header): the ward ranked sickest first, then by what the record is missing.
Open a patient to read their SBAR for the last 12 hours: the current score and the shift's highest, what drives it,
concerns, every call with its arrival, assessment and plan, the next observation and one "if this, then that" step taken
from the NEWS2 and escalation rules. Each sentence has a *Source* button listing the FHIR records behind it; anything the
record does not hold (no plan, no arrival, an overdue observation) is listed as missing, never guessed. *Taken over*
asks you to confirm the patient and bed, then stores the handover as a FHIR document. In Try mode the handover can be
read but not stored. Endpoints: `GET /api/handover?at=…&lang=…` and `POST /api/handover/{patientId}`.

**Live board:** the board listens to `GET /api/live` (Server-Sent Events) and refreshes by itself when something
changes; the header says whether the live link is on. *Play the shift* runs the ward clock at 1×, 60× or 300× (moving
the slider pauses it), so the night plays out on the cards. Events only say "this patient changed"; the board then asks
the API again, which scores as always.

With the FHIR server, Baton writes four FHIR R4 rest-hook `Subscription`s at start-up (vital-sign Observations,
escalation Tasks, concern Flags, patient/family Communications), and HAPI calls `POST /api/fhir/notify` when one of
them changes. To see a new measurement turn a card red:

```bash
docker compose up -d                       # rest-hook subscriptions are enabled in docker-compose.yml
dotnet run --project src/Baton.Scenarios.Cli -- load --fhir http://localhost:8080/fhir
dotnet run --project src/Baton.Api --launch-profile hapi
# open the board at 15:15, then write a new set for bed 03 at 15:10:
dotnet run --project src/Baton.Scenarios.Cli -- observe --bed 03 --at 2026-11-23T15:10:00+03:00 \
  --rr 26 --spo2 91 --o2 2 --sbp 95 --hr 118 --temp 38.9 --acvpu A --fhir http://localhost:8080/fhir
```

The escalation chain is read from FHIR for both data sources. When the API reads from the FHIR server, other events
(Baton's alerts, notes) are not stored there yet, and the patient screen says so.

## Study mode (research prototype)

`/study` runs a small within-subject experiment on synthetic cases: does seeing a previous nurse's graded concern (B)
or an AI alert (C), next to NEWS2 alone (A), change how often a nurse picks the right action, and what happens when the
cue is wrong? It is a research prototype for an ethics application, not a validated instrument.

- **Researcher screen** (`/study`): start the next participant (H01, H02, never a name), or open codes for a group and print
  slips; see who finished, the balance of booklets and screens, and every session; resume or delete one (withdrawal); download
  and restore a backup, download the CSV. It and the report answer only on the computer Baton runs on.
- **Other devices:** when Baton listens on the network, a tablet or phone gets a page that asks for the participant's six-character
  entry code and nothing else. The same code resumes the session on any device.
- **Nothing is lost:** each answer is written to disk at once, choices not sent yet are kept in the browser, the decision time
  stops while the page is hidden, and a lost connection is retried. Every finished session refreshes a zip in
  `Baton:StudyBackupPath`. If that zip holds a session that can no longer be read here, it is set aside instead of being
  overwritten, and the screen names the file to restore.
- **Experts** (second tab): an offline form for each expert (Baton shares the cases out so that each is read by
  three), upload the filled files, see the agreement (Fleiss' kappa) and
  the cases without one. A case is approved by at least three experts of whom two thirds agree; one press writes the approved
  answers into a new version of the case file and keeps the old one. The answer key locks at the first participant's answer.
- **Report** (third tab): recomputed from the completed sessions each time it opens. Line charts of correct decisions as
  participants are added and as the cases go on, every participant's score by code, right and wrong cues apart, times,
  questionnaires, how often a wrong cue was followed, assumption charts, and the planned sample with its power (optional `plan` in the case file). *Run the analysis* runs every
  test of the plan in [`research/analysis/`](research/analysis/README.md) on the same export. For each one it shows the
  question, the test, the effect with its 95% interval, the raw and the Holm-corrected p and one sentence of meaning,
  under main, secondary, robustness or exploratory. A test that cannot be computed says why. It needs R on the server
  (`Baton:Rscript` and `Baton:AnalysisPath`, full paths), and it says so when the planned number is not reached: an
  interim look must not decide when to stop. To try it with invented sessions, set `Baton:StudyMadeUp=true`; the report
  and the export are then marked as made-up data.
- **Participant flow** (`/study?session=…`): consent → five questions about the participant (role, experience as a range,
  NEWS2 and AI use, trust in AI alerts; never the ward or exact age) → instructions → one practice case per kind of
  screen (not recorded) → every case of their booklet once → SUS and raw NASA-TLX → a comparison of the screens (ranks, how often each
  cue seemed right, how it was used) → thank you, with the case file's `debrief`: what the consent text left unsaid, sent
  only once the session is completed. On every case: the decision, worry about the patient (0–10), and
  confidence. The instructions say that a concern and an AI alert can both be wrong, not how often; the cards carry no
  warning of their own, so the two are compared fairly. Each case shows the patient, every set scored by the NEWS2 engine
  and only the cue of its condition; the participant never sees the condition letter, the expert answer or whether the cue was right. Answers
  are taken in order and cannot be changed. Decision time is measured on the screen in milliseconds; the first decision pressed
  and its time are kept too. The parts of a case come one at a time, each large for the same 0.75 seconds: NEWS2, the cue
  if there is one, then the patient. Decision time starts when all are in their place.
- **Assignment:** case *i* of a booklet is in group *i* mod *k*; participant *n* sees group *g* in condition (*g* + *n*)
  mod *k*, so over *k* participants every case of it meets every condition once. The order is a shuffle seeded from the study id and the
  code (reproducible); the same screen comes at most three times in a row.
- **Booklets:** with `"booklets": 3` the file's cases are split, in file order, into three equal booklets and each
  participant answers one: more cases in the study without a longer session. Every *k* participants take the next booklet,
  so any 3*k* in a row show every case in every condition. Balance each booklet. Without the setting everyone sees every case.
- **Break:** with `"breakHalfway": true` in the case file the participant rests after half of their cases. The first and
  second half of the booklet then stay on their own side of the break (balance each half), and which half comes first
  alternates, so recruit in multiples of 2*k* times the number of booklets: six for A + B + C with one booklet, 18 with three. The next case appears, and its time starts, only when the
  participant goes on; they can also return on another day through the same link.
- **Case file** (`Baton:StudyFile`, JSON): consent text, debrief (optional), three practice cases (NEWS2 only, a concern, an AI alert; two
  without AI alerts), cases (patient, chart notes, observation sets, a graded
  concern 0–3 and an AI alert, each with whether it is correct and which action it points to, and the expert answer),
  10 SUS and 6 NASA-TLX items, in Turkish and English. The bundled `src/Baton.Api/Study/sample-study.json` has three
  invented demo cases; a real study keeps its file outside the repository. The file is checked at start-up. An optional
  `glossary` makes medical terms pressable: a short, neutral explanation opens under the text, the same in every condition.
- **Data:** one JSON-lines file per session in `Baton:StudyDataPath` (default `study-data/`, git-ignored), written as
  each answer is given, so a restart loses nothing. `GET /api/study/export.csv` gives one long-format CSV (a row per
  case and per questionnaire item: condition, cue, cue correctness, NEWS2, decision, expert answer, correct, followed
  the cue, worry, confidence, decision time, first decision and its time, SUS score, NASA-TLX raw score, and the
  participant's background and screen comparison).

- **Questionnaire wording:** the Turkish SUS items and the labels of their scale are the published SUS-TR, word for word:
  Demirkol D, Şeneler Ç (2018), *Uşak Üniversitesi Sosyal Bilimler Dergisi* 11(3):237–253, Table A2
  ([article](https://dergipark.org.tr/tr/pub/usaksosbil/issue/40289/480920)). Do not edit them; what "the system" means is
  said in the instruction above the items. The Turkish NASA-TLX text is provisional: it is to be replaced by the
  validated adaptation (Sönmez et al. 2017, [doi:10.1111/jocn.13476](https://doi.org/10.1111/jocn.13476)) once its
  authors share the items.

`npm run check:layout` in `web/` opens every study screen in a real browser (Edge or Chrome), from 320 to 1440 px, at 200 % zoom
and on paper, light and dark, Turkish and English, and fails when anything overflows, is cut or overlaps. CI runs it on every push.

### A folder to hand over

[`research/kit/build.ps1`](research/kit/build.ps1) builds a folder for a researcher with a 64-bit Windows computer: Baton with its
web pages, R with the packages of the analysis, the case file, two one-page guides and start files to double-click. Nothing has
to be installed and nothing leaves the computer.

```powershell
powershell -ExecutionPolicy Bypass -File research/kit/build.ps1 -Cases <case file> -Out <folder outside the repository>
```

## Research model (WP3)

[`research/model/`](research/model/README.md) compares an emergency-department triage model with NEWS2 on
MIMIC-IV-ED: one command from the PhysioNet folder to aggregate result tables (AUROC, calibration, subgroups). The
credentialed data never enters this repository; the code is tested on a synthetic dataset in the same layout
(`python -m batonmodel demo`).

## Study analysis

[`research/analysis/`](research/analysis/README.md) turns the study mode's CSV export into the result tables: a
mixed-effects logistic regression as the one main result (each cue against NEWS2 alone, on cases of the same kind), with secondary, robustness and exploratory tests beside it
(R; `lme4`, `lmerTest`, `emmeans`, `glmmTMB`, `ordinal`, `DHARMa`). It also simulates the power of a study before anyone is
asked to take part (`Rscript run.R power`). [`replication/`](research/analysis/replication/README.md) holds a data dictionary, a
made-up export and its expected results, so anybody can check that their computer gives the same numbers.

## Tech stack

ASP.NET Core (C#) with the Firely .NET SDK · React + TypeScript (Vite) ·
PostgreSQL + HAPI FHIR server · a seeded scenario generator for synthetic data ·
HL7 FHIR R4, LOINC, CDS Hooks, SMART on FHIR · Docker, GitHub Actions, AWS.

## Safety and scope

- Not a medical device. Not for clinical use. Synthetic data only.
- Software that raises time-sensitive clinical alerts is likely to be regulated as a medical device
  (for example under EU MDR Rule 11). Baton is a demonstration and will stay one.
- Only adults (16+) are in scope of NEWS2. NEWS2 is not validated for pregnancy or children.

## NEWS2 attribution

Baton's scoring follows the NEWS2 chart published by the Royal College of Physicians:

> Royal College of Physicians. *National Early Warning Score (NEWS) 2.* Updated report of a working
> party. London: RCP, 2017.

NEWS2 is © Royal College of Physicians 2017. Baton does not reproduce or redesign the official
NEWS2 chart. Baton is not affiliated with or endorsed by the RCP.

## Licence

[Apache License 2.0](LICENSE). The software is provided "as is", without warranty; it is not a medical
device and must not be used for patient care. Third-party components keep their own licences
(Firely .NET SDK: BSD-3-Clause; HAPI FHIR: Apache-2.0).
