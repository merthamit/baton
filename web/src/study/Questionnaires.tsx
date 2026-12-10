import { useId, useState } from 'react';
import { useT } from '../i18n/LanguageProvider';
import { Slider, StepActions } from './fields';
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
        {tlx.map((item) => (
          <Slider
            key={item.key}
            label={item.label}
            low={item.low}
            high={item.high}
            value={tlxAnswers[item.key]}
            onChange={(value) => setTlx((all) => ({ ...all, [item.key]: value }))}
          />
        ))}
      </section>

      <section className="study-card study-answer">
        <StepActions error={error} saving={saving} label={t.studyNext} onPress={() => void finish()} />
      </section>
    </article>
  );
}
