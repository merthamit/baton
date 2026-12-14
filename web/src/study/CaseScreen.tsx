import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useT } from '../i18n/LanguageProvider';
import { floorTierOf, riskText, shapeOf, tierOf } from '../risk';
import { Shape } from '../ui/Icon';
import { Cue } from './Cue';
import { Explained } from './Explained';
import { readDraft, usePageHidden, writeDraft } from './draft';
import { Choices } from './fields';
import { partMs } from './motion';
import { MeasureTable } from './MeasureTable';
import { News2Info } from './News2Info';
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
  /** Where the choices and the time so far are kept, so a reload goes on from them. The practice case keeps none. */
  draft?: string;
  /** Saves the answer; resolves to an error message, or null when saved. */
  onSubmit: (answer: CaseAnswer) => Promise<string | null>;
}

/** The choices and, in milliseconds since the whole case was on screen, the time so far. */
interface CaseDraft {
  decision: StudyDecision | null;
  worry: number | null;
  confidence: number | null;
  elapsed: number;
  first: { decision: StudyDecision; ms: number } | null;
  decidedMs: number | null;
  /** How often and how long "What is NEWS2?" was open before the decision now standing; what comes after it is not decision time. */
  decidedInfo: { opens: number; ms: number } | null;
  infoOpens: number;
  infoMs: number;
}
const nothing: CaseDraft = { decision: null, worry: null, confidence: null, elapsed: 0, first: null, decidedMs: null, decidedInfo: null, infoOpens: 0, infoMs: 0 };
const keepEveryMs = 2000;
/** The server takes no time above an hour. A case left open longer is written as an hour: refusing it would lock the person out. */
const longestMs = 3_600_000;

/**
 * One study case: the patient, every set scored by the engine, the cue of this trial's condition (if any), then the
 * decision, how worried (0–10) and how sure. Decision time runs from the whole case on screen to the last decision press, in whole
 * milliseconds; the first decision pressed and its time are kept too. The parts come one at a time,
 * each large in front of the case for the same short time: NEWS2, the cue if there is one, then the patient. Decision
 * time starts when all of them are in their place, so a screen with one part more does not count as slower. It stands still
 * while the page cannot be seen or the nurse has stepped out, and goes on from where it was after a reload.
 */
export function CaseScreen({ view, glossary = noTerms, heading, note, nextLabel, progress, away = false, draft, onSubmit }: CaseScreenProps) {
  const { t } = useT();
  const ids = { decision: useId(), confidence: useId() };
  const kept = useRef<CaseDraft>(nothing);
  const [decision, setDecision] = useState<StudyDecision | null>(() => (kept.current = { ...nothing, ...readDraft<CaseDraft>(draft) }).decision);
  const [worry, setWorry] = useState(kept.current.worry);
  const [confidence, setConfidence] = useState(kept.current.confidence);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shownAt = useRef<number | null>(null);
  const [step, setStep] = useState(0);
  const stopped = usePageHidden() || away;
  const stoppedAt = useRef<number | null>(null);

  /** Decision time so far. It stands still while stopped. */
  const elapsed = () => (shownAt.current === null ? kept.current.elapsed : Math.max(0, Math.round((stoppedAt.current ?? performance.now()) - shownAt.current)));
  const infoSince = useRef<number | null>(null);
  /** Moves the time "What is NEWS2?" has been open so far into the draft. */
  const countInfo = () => {
    if (infoSince.current !== null) {
      const now = elapsed();
      kept.current = { ...kept.current, infoMs: kept.current.infoMs + now - infoSince.current };
      infoSince.current = now;
    }
  };
  const toggleInfo = (open: boolean) => {
    countInfo();
    infoSince.current = open ? elapsed() : null;
    keep(open ? { infoOpens: kept.current.infoOpens + 1 } : {});
  };
  const keep = (change: Partial<CaseDraft> = {}) => {
    kept.current = { ...kept.current, elapsed: elapsed(), ...change };
    writeDraft(draft, kept.current);
  };

  useEffect(() => {
    if (!stopped) {
      return;
    }
    stoppedAt.current = performance.now();
    return () => {
      if (shownAt.current !== null && stoppedAt.current !== null) {
        shownAt.current += performance.now() - Math.max(stoppedAt.current, shownAt.current);
      }
      stoppedAt.current = null;
    };
  }, [stopped]);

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
    const start = () => {
      shownAt.current = performance.now() - kept.current.elapsed;
    };
    start();
    // Measured from the frame the whole case is painted in, where the browser offers it.
    if (typeof requestAnimationFrame === 'function') {
      const frame = requestAnimationFrame(start);
      return () => cancelAnimationFrame(frame);
    }
    return undefined;
  }, [step, complete]);

  // The time is kept every few seconds and when the page goes away, so a crash costs at most those seconds.
  useEffect(() => {
    if (!complete || !draft) {
      return undefined;
    }
    const save = () => {
      countInfo();
      keep();
    };
    const timer = setInterval(save, keepEveryMs);
    window.addEventListener('pagehide', save);
    return () => {
      clearInterval(timer);
      window.removeEventListener('pagehide', save);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keep reads refs only
  }, [complete, draft]);

  const choose = (d: StudyDecision) => {
    setDecision(d);
    countInfo();
    const ms = elapsed();
    keep({ decision: d, decidedMs: ms, decidedInfo: { opens: kept.current.infoOpens, ms: kept.current.infoMs }, first: kept.current.first ?? { decision: d, ms } });
  };
  const chooseWorry = (value: number) => {
    setWorry(value);
    keep({ worry: value });
  };
  const chooseConfidence = (value: number) => {
    setConfidence(value);
    keep({ confidence: value });
  };

  const submit = async () => {
    if (!decision || worry === null || !confidence || saving) {
      return;
    }
    const info = kept.current.decidedInfo ?? { opens: kept.current.infoOpens, ms: kept.current.infoMs };
    const decided = kept.current.decidedMs ?? elapsed();
    const opening = kept.current.first ?? { decision, ms: decided };
    setSaving(true);
    setError(null);
    const problem = await onSubmit({
      decision,
      worry,
      confidence,
      rtMs: Math.min(decided, longestMs),
      firstDecision: opening.decision,
      firstRtMs: Math.min(opening.ms, longestMs),
      infoOpens: info.opens,
      infoMs: Math.min(info.ms, longestMs),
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
        <section className="case-cell case-file">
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
                <News2Info onToggle={toggleInfo}>
                  <span className="study-latest-label muted">{t.studyLatest}</span>
                  <span className="score">
                    <Shape shape={shapeOf(tier)} />
                    <span className="score-n mono">{latest.total ?? '—'}</span>
                  </span>
                </News2Info>
                <span className="risk">{riskText(latest, t)}</span>
              </div>
              <MeasureTable points={view.points} />
              <p className="study-hint muted">
                {t.studySubHint} {t.studyMindHint}
                {glossary.length > 0 && ` ${t.studyTermHint}`}
              </p>
            </Reveal>
          )}
        </section>

        <div className="case-side">
          {hasCue && (
            <Reveal state={stateOf('cue')} label={view.concern ? t.studyConcernTitle : t.studyAiTitle} className="case-cell cue">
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
              onChange={chooseWorry}
              options={[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((value) => ({ value, label: value }))}
              ends={t.studyWorryEnds}
              fills
            />

            <fieldset className="choice-group" aria-labelledby={ids.confidence}>
              <legend id={ids.confidence}>{t.studyConfidenceQ}</legend>
              <div className="choices choices-5">
                {[1, 2, 3, 4, 5].map((n) => (
                  <label key={n} className="choice">
                    <input type="radio" name={`${ids.confidence}-confidence`} value={n} checked={confidence === n} onChange={() => chooseConfidence(n)} />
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
