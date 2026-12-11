import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useT } from '../i18n/LanguageProvider';
import { ObservationTable } from '../patient/ObservationTable';
import { floorTierOf, riskText, shapeOf, tierOf } from '../risk';
import { Shape } from '../ui/Icon';
import { Cue, EdgeLight } from './Cue';
import { Explained } from './Explained';
import { Choices } from './fields';
import { partMs } from './motion';
import { Reveal, type RevealState } from './Reveal';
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

/**
 * One study case: the patient, every set scored by the engine, the cue of this trial's condition (if any), then the
 * decision, how worried (0–10) and how sure. Decision time runs from the whole case on screen to the last decision press, in whole
 * milliseconds; the first decision pressed and its time are kept too. The parts come one at a time,
 * each large in front of the case for the same short time: NEWS2, the cue if there is one, then the patient. Decision
 * time starts when all of them are in their place, so a screen with one part more does not count as slower.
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
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (!away) {
      return;
    }
    const left = performance.now();
    return () => {
      awayMs.current += performance.now() - left;
    };
  }, [away]);

  const latest = view.points.at(-1) ?? null;
  const tier = tierOf(latest) ?? floorTierOf(latest);

  const hasCue = Boolean(view.concern ?? view.aiAlert);
  const steps = [latest && 'news2', hasCue && 'cue', 'patient'].filter(Boolean);
  const stateOf = (part: 'news2' | 'cue' | 'patient'): RevealState => {
    const at = steps.indexOf(part);
    return at < step ? 'placed' : at === step ? 'large' : 'waiting';
  };
  const complete = step === steps.length;

  useEffect(() => {
    if (!complete) {
      const timer = setTimeout(() => setStep((n) => n + 1), partMs);
      return () => clearTimeout(timer);
    }
    shownAt.current = performance.now();
    // Measured from the frame the whole case is painted in, where the browser offers it.
    if (typeof requestAnimationFrame === 'function') {
      const frame = requestAnimationFrame(() => {
        shownAt.current = performance.now();
      });
      return () => cancelAnimationFrame(frame);
    }
    return undefined;
  }, [step, complete]);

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
          <Reveal state={stateOf('patient')} label={t.studyPatientTitle} className="case-patient">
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
          </Reveal>
          {latest && (
            <Reveal state={stateOf('news2')} label={t.studyLatest} className="case-news2">
              <div className="study-latest" data-tier={tier ?? 'none'} data-risk={latest.risk ?? undefined}>
                <span className="study-latest-label muted">{t.studyLatest}</span>
                <span className="score">
                  <Shape shape={shapeOf(tier)} />
                  <span className="score-n mono">{latest.total ?? '—'}</span>
                </span>
                <span className="risk">{riskText(latest, t)}</span>
              </div>
            </Reveal>
          )}
          <div className="case-rest" style={complete ? undefined : { visibility: 'hidden' }}>
          <ObservationTable points={view.points} scale2={false} />
          <p className="study-hint muted">
            {t.studySubHint}
            {glossary.length > 0 && ` ${t.studyTermHint}`}
          </p>
          </div>
        </section>

        <div className="case-side">
          {hasCue && (
            <Reveal
              state={stateOf('cue')}
              label={view.concern ? t.studyConcernTitle : t.studyAiTitle}
              className="case-cell cue"
              backdrop={<EdgeLight />}
            >
              <Cue view={view} />
            </Reveal>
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
