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

`web/src/study/study.css` sets its own tokens on pages that hold `.study`; the ward board is not affected.

- Violet is the only accent: buttons, selection, progress. It is not a NEWS2 colour, so nothing on a case competes with
  the risk tiers. The concern and the AI alert share one plain cell; neither may look stronger than the other.
  It is a tinted cell with one quiet violet for the level, its three blocks and the lights on its edge; the colour
  does not change with the level.
- The parts of a case arrive one at a time, large over a darkened case for 0.75 seconds, and move to their place by
  themselves: NEWS2 with its table, the cue if there is one, the patient. One time and one movement for all; both cues have one size.
- Pages outside the cases join a dark plate with a large heading to a light content panel. The plate carries a syringe
  drawn in dashed lines.
- The answer part of a case is the one dark, heavy surface on it: a large question, full-width decisions, a worry scale
  that fills up, three lines that light as each question is answered. It is the same for every kind of screen.
- Motion plays once when a page, a chart or the report comes into view, and not at all with reduced motion. On a case
  only the cue moves before a press: its filled blocks glow and two lights run round its edge. A short "recorded" moment
  sits between two cases, outside the measured decision time, and the syringe empties by one step.
- "Leave" and "Delete the test" stay in the header during a test, quieter than the decision. Time spent on the leave page
  or the delete question is not decision time. The way home is offered only after leaving, as home shows other codes.
- Report: one colour per kind of screen in the line charts (checked for colour blindness in both themes), one colour for
  bars, every value also in text or a table.
