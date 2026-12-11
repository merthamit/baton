import { useT } from '../i18n/LanguageProvider';
import type { CaseView } from './studyClient';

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
export function EdgeLight() {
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

/** What a cue says: the colleague's concern or the AI alert. One component for both, so neither looks stronger. */
export function Cue({ view }: { view: CaseView }) {
  const { t } = useT();
  const { concern, aiAlert } = view;
  return (
    <>
      <h3>{concern ? t.studyConcernTitle : t.studyAiTitle}</h3>
      <p className="cue-level">
        <Strength filled={concern ? concern.level : { Low: 1, Medium: 2, High: 3 }[aiAlert!.level]} />
        <strong>{concern ? t.studyConcernLevel(concern.level) : t.studyAiLevel(aiAlert!.level)}</strong>
      </p>
      <p className="cue-text">{concern ? concern.reason : aiAlert!.message}</p>
      {concern && <p className="muted">{t.studyConcernBy(concern.time, concern.by)}</p>}
    </>
  );
}
