# Baton design: calm clinical

The ward board is an operating screen: a nurse in charge reads it in seconds, often on a shared screen in a lit ward,
sometimes on a phone at the bedside. Precision and restraint, not decoration.

## Principles

- **Colour only where attention is needed.** A normal patient is uncoloured. Blue belongs to the interface (buttons,
  links, selection), never to risk.
- **NEWS2 bands, always with a number, a word and a shape** (colour is never the only signal):
  score 0 uncoloured (circle) · 1–4 pale yellow (triangle) · a single parameter scoring 3 pale with an orange outline
  (diamond) · 5–6 solid orange (diamond) · 7+ solid red (square), the one saturated alarm on the board, with a red
  frame on a faintly red card.
- **Overdue is a task state, not a risk:** shown with a clock, separately from the score.
- **Beds keep their places** (bed order); the summary strip above them counts high and medium risk, sets overdue,
  calls waiting and concerns.
- **Light by default**, dark on request (theme switch, remembered in the browser).

## Buttons: every colour is a meaning

- **Blue (`.btn.primary`)** goes on: play the night, enter an observation, take over, the doctor's next step.
- **Green (`.btn.confirm`)** confirms or saves: Save an observation, Confirm in a dialog.
- **Orange (`.btn.escalate`, solid)** escalates: Call doctor, Call now, confirming a call. **Orange outline
  (`.btn.concern`)** raises a concern, matching the concern flag on the card.
- **Red (`.btn.danger`, solid)** ends something or is the urgent call: confirming End shift, the suggested senior or
  critical-care call. **Red outline (`.btn.danger-outline`)**: End shift itself.
- **Plain (`.btn`)** cancels, closes, retries, pauses.
- Switches (Board | Handover, Watch | Try | Shift, speed, language, theme) are not actions: Board | Handover are
  underlined tabs; the others are segmented controls, a grey track with the chosen option as a raised white chip,
  so they never compete with risk colours or the action buttons.

## Layout

- Slim synthetic-data strip (full width) → app bar: ward name, *Board | Handover* tabs, live link, language, theme →
  mode bar: *Watch | Try | Shift* with one sentence on what the mode does → time control or the live shift banner →
  ward summary → workspace.
- Workspace ≥1200 px: beds on the left, the selected patient (or SBAR) in a sticky panel on the right (40 %). Below
  that width the patient stacks under the beds.
- Phone (375 px): tabs and mode buttons span the width, tools on one row, explanatory lines hidden.

## Tokens

Defined in `web/src/styles/tokens.css` (light and `[data-theme='dark']`). Type: Atkinson Hyperlegible for text,
IBM Plex Mono with tabular numerals for clinical numbers. Cards 12 px radius, one border (no shadow), buttons ≥38 px
high (≥44 px for the main actions on touch).

## Study mode

The look of a medicine box: flat fields of print blue, white card, blister foil. `web/src/study/tablet.css` holds the
colours, everything that can be pressed and the tablets; `study.css` holds the pages. Both set their own tokens on pages
that hold `.study`, so the ward board is not affected. Test of the look: without the logo it could still only be this study.

- **Shape is meaning.** Boxes have square corners. What can be pressed is a tablet or a capsule: round, outlined, filled
  once chosen. No shadows, no gradients, no rounded cards.
- **Colour.** Print blue (`--field`) is the ground for headings, the case bar and the answer; foil grey for cues and
  notes. Pink and mint are on tablets outside the cases, and pink on the one button that saves an answer. Yellow, orange
  and red stay with NEWS2, so nothing on a case competes with the risk.
- **Type.** Archivo, wide and heavy, for headings, buttons and numbers; narrow where a table must fit a phone. Atkinson
  Hyperlegible for text. Both carry every Turkish letter.
- **Both cues share every rule.** Ink on foil, three capsules for the strength, no colour by level, no movement. Neither
  the concern nor the AI alert may look stronger than the other, and nothing hints at the right decision.
- **The blister is the progress.** One pocket for each case, pressed out when it is answered, a gap at the break.
- **The parts of a case** arrive one at a time, large over a darkened case for 0.75 seconds, and go to their place:
  NEWS2 with its table, the cue if there is one, the patient. One time and one movement for all.
- **The answer** is the same blue field on every kind of screen: a large question, full-width decisions, three lines that
  fill as each question is answered.
- **Measurements** are rows, times are columns, as on a bedside chart: nothing is hidden beside the table on a phone.
  Other tables turn into lists of names and values below 900 px.
- **The opening** (`Opening.tsx`, `openingScene.ts`, three.js in a file of its own) is the one staged moment: two halves of a
  glass capsule close around a swirl of beads, the light goes off at the joint and the loose tablets fall into a heartbeat.
  Once in each tab, never on a link to a session. Words and buttons are there before the film and do not wait for it. A
  still picture with reduced motion or a slow computer; the plain blue page without WebGL.
- **Motion** only answers a press, shows the arriving part, presses out the tablet after a case (outside the measured
  time) and draws the charts once. None with reduced motion.
- "Leave" and "Delete the test" stay in the header during a test, quieter than the decision. Time spent on the leave page
  or the delete question is not decision time. The way home is offered only after leaving, as home shows other codes.
- Report: one colour for each kind of screen in the line charts (checked for colour blindness in both themes), one colour
  for bars, every value also in text or a table.
- The expert form (`src/Baton.Api/Study/expert-form.html`) and the two guides are single files that work without a
  network; they repeat the tokens and use the system font.
- `npm run check:layout` opens every screen in a real browser, 320 to 1440 px wide, and fails on overflow, cut text,
  overlapping buttons, small targets and weak contrast.
