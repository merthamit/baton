import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useT } from '../i18n/LanguageProvider';
import { ObservationTable } from '../patient/ObservationTable';
import { floorTierOf, riskText, shapeOf, tierOf } from '../risk';
import { Shape } from '../ui/Icon';
import { Explained } from './Explained';
import { Choices } from './fields';
import { decisions, type CaseAnswer, type CaseView, type GlossaryEntry, type StudyDecision } from './studyClient';

const noTerms: GlossaryEntry[] = [];

interface CaseScreenProps {
  view: CaseView;
  /** Terms that can be pressed for an explanation. */
  glossary?: GlossaryEntry[];
  heading: string;
  /** A line under the heading (the practice case says it is not recorded). */
  note?: string;
  nextLabel?: string;
  /** Shown beside the heading: how far along the cases are. */
  progress?: ReactNode;
  /** The nurse stepped out (the leave page or its question is open): that time is not decision time. */
  away?: boolean;
  /** Saves the answer; resolves to an error message, or null when saved. */
  onSubmit: (answer: CaseAnswer) => Promise<string | null>;
}

/** The cue's strength as filled blocks out of three: the concern 0–3, the AI alert Low/Medium/High as 1–3. Same look for both. */
function Strength({ filled }: { filled: number }) {
  return (
    <span className="cue-strength" aria-hidden="true">
      {[1, 2, 3].map((n) => (
        <span key={n} data-on={n <= filled || undefined} />
      ))}
    </span>
  );
}

/** Two lights that leave opposite corners and follow the edge of a cue, each with a fading tail. The same for both cues. */
function EdgeLight() {
  return (
    <svg className="edge-light" aria-hidden="true" focusable="false">
      <rect className="edge" />
      {['first', 'second'].map((light) => (
        <g key={light} className={light}>
          {['tail', 'body', 'head'].map((part) => (
            <rect key={part} className={part} pathLength={100} />
          ))}
        </g>
      ))}
    </svg>
  );
}

/**
 * One study case: the patient, every set scored by the engine, the cue of this trial's condition (if any), then the
 * decision, how worried (0–10) and how sure. Decision time runs from the first paint to the last decision press, in whole
 * milliseconds; the first decision pressed and its time are kept too.
 */
export function CaseScreen({ view, glossary = noTerms, heading, note, nextLabel, progress, away = false, onSubmit }: CaseScreenProps) {
  const { t } = useT();
  const ids = { decision: useId(), confidence: useId() };
  const [decision, setDecision] = useState<StudyDecision | null>(null);
  const [worry, setWorry] = useState<number | null>(null);
  const [confidence, setConfidence] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shownAt = useRef<number | null>(null);
  const first = useRef<{ decision: StudyDecision; at: number } | null>(null);
  const decidedAt = useRef<number | null>(null);
  const awayMs = useRef(0);

  useEffect(() => {
    if (!away) {
      return;
    }
    const left = performance.now();
    return () => {
      awayMs.current += performance.now() - left;
    };
  }, [away]);

  useEffect(() => {
    shownAt.current = performance.now();
    // Measured from the frame the case is painted in, where the browser offers it.
    if (typeof requestAnimationFrame === 'function') {
      const frame = requestAnimationFrame(() => {
        shownAt.current = performance.now();
      });
      return () => cancelAnimationFrame(frame);
    }
    return undefined;
  }, []);

  const latest = view.points.at(-1) ?? null;
  const tier = tierOf(latest) ?? floorTierOf(latest);

  const choose = (d: StudyDecision) => {
    setDecision(d);
    const now = performance.now() - awayMs.current;
    first.current ??= { decision: d, at: now };
    decidedAt.current = now;
  };

  const submit = async () => {
    if (!decision || worry === null || !confidence || saving) {
      return;
    }
    const sinceShown = (at: number) => Math.max(0, Math.round(at - (shownAt.current ?? at)));
    const decided = decidedAt.current ?? performance.now();
    const opening = first.current ?? { decision, at: decided };
    setSaving(true);
    setError(null);
    const problem = await onSubmit({
      decision,
      worry,
      confidence,
      rtMs: sinceShown(decided),
      firstDecision: opening.decision,
      firstRtMs: sinceShown(opening.at),
    });
    setSaving(false);
    setError(problem);
  };

  return (
    <article className="study-case">
      <header className="study-case-head">
        <h2>{heading}</h2>
        {progress}
        {note && <p className="study-note">{note}</p>}
      </header>

      <div className="case-frame">
        <section className="case-cell patient">
          <p className="study-patient">{t.studyPatientLine(view.patient.age, view.patient.sex)}</p>
          <p className="study-story">
            <Explained text={view.patient.story} glossary={glossary} />
          </p>
          {view.patient.details.length > 0 && (
            <dl className="study-details">
              {view.patient.details.map((d) => (
                <div key={d.label}>
                  <dt>{d.label}</dt>
                  <dd>
                    <Explained text={d.text} glossary={glossary} />
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {latest && (
            <div className="study-latest" role="group" aria-label={t.studyLatest} data-tier={tier ?? 'none'} data-risk={latest.risk ?? undefined}>
              <span className="study-latest-label muted">{t.studyLatest}</span>
              <span className="score">
                <Shape shape={shapeOf(tier)} />
                <span className="score-n mono">{latest.total ?? '—'}</span>
              </span>
              <span className="risk">{riskText(latest, t)}</span>
            </div>
          )}
          <ObservationTable points={view.points} scale2={false} />
          <p className="study-hint muted">
            {t.studySubHint}
            {glossary.length > 0 && ` ${t.studyTermHint}`}
          </p>
        </section>

        <div className="case-side">
          {view.concern && (
            <section className="case-cell cue" aria-label={t.studyConcernTitle}>
              <EdgeLight />
              <h3>{t.studyConcernTitle}</h3>
              <p className="cue-level">
                <Strength filled={view.concern.level} />
                <strong>{t.studyConcernLevel(view.concern.level)}</strong>
              </p>
              <p className="cue-text">{view.concern.reason}</p>
              <p className="muted">{t.studyConcernBy(view.concern.time, view.concern.by)}</p>
            </section>
          )}

          {view.aiAlert && (
            <section className="case-cell cue" aria-label={t.studyAiTitle}>
              <EdgeLight />
              <h3>{t.studyAiTitle}</h3>
              <p className="cue-level">
                <Strength filled={{ Low: 1, Medium: 2, High: 3 }[view.aiAlert.level]} />
                <strong>{t.studyAiLevel(view.aiAlert.level)}</strong>
              </p>
              <p className="cue-text">{view.aiAlert.message}</p>
            </section>
          )}

          <section className="case-cell study-answer">
            <div className="answer-steps" aria-hidden="true">
              {[decision !== null, worry !== null, confidence !== null].map((done, i) => (
                <span key={i} data-on={done || undefined} />
              ))}
            </div>
            <p className="answer-lead">{t.studyYourDecision}</p>
            <fieldset className="choice-group decision" aria-labelledby={ids.decision}>
              <legend id={ids.decision}>{t.studyDecisionQ}</legend>
              <div className="choices choices-3">
                {decisions.map((d) => (
                  <label key={d} className="choice">
                    <input type="radio" name={`${ids.decision}-decision`} value={d} checked={decision === d} onChange={() => choose(d)} />
                    <span>{t.studyDecisionName(d)}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <Choices
              question={t.studyWorryQ}
              columns={11}
              value={worry}
              onChange={setWorry}
              options={[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((value) => ({ value, label: value }))}
              ends={t.studyWorryEnds}
              fills
            />

            <fieldset className="choice-group" aria-labelledby={ids.confidence}>
              <legend id={ids.confidence}>{t.studyConfidenceQ}</legend>
              <div className="choices choices-5">
                {[1, 2, 3, 4, 5].map((n) => (
                  <label key={n} className="choice">
                    <input type="radio" name={`${ids.confidence}-confidence`} value={n} checked={confidence === n} onChange={() => setConfidence(n)} />
                    <span className="choice-stack">
                      <span className="mono choice-n">{n}</span>
                      <span>{t.studyConfidenceName(n)}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>

            {error && (
              <p className="study-error" role="alert">
                {error}
              </p>
            )}
            <div className="study-actions">
              <button type="button" className="btn confirm" disabled={!decision || worry === null || !confidence || saving} onClick={() => void submit()}>
                {saving ? t.studySaving : (nextLabel ?? t.studyNext)}
              </button>
            </div>
          </section>
        </div>
      </div>
    </article>
  );
}
