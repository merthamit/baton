import { useId, useState } from 'react';
import { useT } from '../i18n/LanguageProvider';
import type { StudySessionView } from './studyClient';

interface QuestionnairesProps {
  sus: string[];
  tlx: StudySessionView['tlx'];
  /** Saves both; resolves to an error message, or null when saved. */
  onSubmit: (sus: number[], tlx: Record<string, number>) => Promise<string | null>;
}

/** SUS (10 items, 1–5) and raw NASA-TLX (6 sliders, 0–100 in steps of 5). Every item must be answered; a slider must be moved. */
export function Questionnaires({ sus, tlx, onSubmit }: QuestionnairesProps) {
  const { t } = useT();
  const prefix = useId();
  const [susAnswers, setSus] = useState<(number | null)[]>(() => sus.map(() => null));
  const [tlxAnswers, setTlx] = useState<Record<string, number>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const finish = async () => {
    const complete = susAnswers.every((v) => v !== null) && tlx.every((item) => tlxAnswers[item.key] !== undefined);
    if (!complete) {
      setError(t.studyFillAll);
      return;
    }
    setSaving(true);
    setError(null);
    const problem = await onSubmit(susAnswers as number[], Object.fromEntries(tlx.map((item) => [item.key, tlxAnswers[item.key]!])));
    setSaving(false);
    setError(problem);
  };

  return (
    <article className="study-case">
      <section className="study-card">
        <h2>{t.studySusTitle}</h2>
        <p className="study-note">{t.studySusIntro}</p>
        <ol className="sus-list">
          {sus.map((text, i) => (
            <li key={i}>
              <fieldset className="choice-group" role="radiogroup" aria-label={`${i + 1}. ${text}`}>
                <legend>
                  <span className="mono">{i + 1}.</span> {text}
                </legend>
                <div className="choices choices-5">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <label key={n} className="choice">
                      <input
                        type="radio"
                        name={`${prefix}-sus-${i}`}
                        checked={susAnswers[i] === n}
                        onChange={() => setSus((all) => all.map((v, j) => (j === i ? n : v)))}
                      />
                      <span>{t.studySusScale(n)}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            </li>
          ))}
        </ol>
      </section>

      <section className="study-card">
        <h2>{t.studyTlxTitle}</h2>
        <p className="study-note">{t.studyTlxIntro}</p>
        {tlx.map((item) => {
          const value = tlxAnswers[item.key];
          const labelId = `${prefix}-tlx-${item.key}`;
          // A press or key on the slider answers it even where it already stands (no change event fires at 50).
          const settle = (e: { currentTarget: HTMLInputElement }) => {
            const settled = Number(e.currentTarget.value);
            setTlx((all) => ({ ...all, [item.key]: settled }));
          };
          return (
            <div key={item.key} className="tlx-item">
              <p id={labelId}>{item.label}</p>
              <div className="tlx-row">
                <span className="muted">{item.low}</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={value ?? 50}
                  data-unset={value === undefined || undefined}
                  aria-labelledby={labelId}
                  aria-valuetext={value === undefined ? t.studyTlxUnset : String(value)}
                  onChange={settle}
                  onPointerUp={settle}
                  onKeyUp={settle}
                />
                <span className="muted">{item.high}</span>
                <output className="mono">{value ?? t.studyTlxUnset}</output>
              </div>
            </div>
          );
        })}
      </section>

      <section className="study-card study-answer">
        {error && (
          <p className="study-error" role="alert">
            {error}
          </p>
        )}
        <div className="study-actions">
          <button type="button" className="btn confirm" disabled={saving} onClick={() => void finish()}>
            {saving ? t.studySaving : t.studyFinish}
          </button>
        </div>
      </section>
    </article>
  );
}
