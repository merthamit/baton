import { useId, useState } from 'react';
import { useT } from '../i18n/LanguageProvider';
import { useDraft } from './draft';
import { Slider, StepActions, useMissing } from './fields';
import { Split } from './Split';
import type { StudySessionView } from './studyClient';

interface QuestionnairesProps {
  sus: string[];
  tlx: StudySessionView['tlx'];
  draft?: string;
  /** Saves both; resolves to an error message, or null when saved. */
  onSubmit: (sus: number[], tlx: Record<string, number>) => Promise<string | null>;
}

/** SUS (10 items, 1–5) and raw NASA-TLX (6 sliders, 0–100 in steps of 5). Every item must be answered; a slider must be moved. */
export function Questionnaires({ sus, tlx, draft, onSubmit }: QuestionnairesProps) {
  const { t } = useT();
  const prefix = useId();
  const [{ susAnswers, tlxAnswers }, change] = useDraft(draft, { susAnswers: sus.map((): number | null => null), tlxAnswers: {} as Record<string, number> });
  const [error, setError] = useState<string | null>(null);
  const { form, mark, show } = useMissing();
  const [saving, setSaving] = useState(false);

  const finish = async () => {
    const complete = susAnswers.every((v) => v !== null) && tlx.every((item) => tlxAnswers[item.key] !== undefined);
    if (!complete) {
      setError(t.studyFillAll);
      show();
      return;
    }
    setSaving(true);
    setError(null);
    const problem = await onSubmit(susAnswers as number[], Object.fromEntries(tlx.map((item) => [item.key, tlxAnswers[item.key]!])));
    setSaving(false);
    setError(problem);
  };

  return (
    <article className="study-case" ref={form}>
      <Split title={t.studySusTitle} note={t.studySusIntro}>
        <ol className="sus-list">
          {sus.map((text, i) => (
            <li key={i}>
              <fieldset className="choice-group" role="radiogroup" aria-label={`${i + 1}. ${text}`} data-missing={mark(susAnswers[i] !== null)}>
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
                        onChange={() => change({ susAnswers: susAnswers.map((v, j) => (j === i ? n : v)) })}
                      />
                      <span data-n={n}>{t.studySusScale(n)}</span>
                    </label>
                  ))}
                </div>
                <div className="choice-ends muted" aria-hidden="true">
                  <span>{t.studySusScale(1)}</span>
                  <span>{t.studySusScale(5)}</span>
                </div>
              </fieldset>
            </li>
          ))}
        </ol>
      </Split>

      <Split title={t.studyTlxTitle} note={t.studyTlxIntro}>
        {tlx.map((item) => (
          <Slider
            key={item.key}
            label={item.label}
            low={item.low}
            high={item.high}
            value={tlxAnswers[item.key]}
            missing={mark(tlxAnswers[item.key] !== undefined)}
            onChange={(value) => change({ tlxAnswers: { ...tlxAnswers, [item.key]: value } })}
          />
        ))}
        <StepActions error={error} saving={saving} label={t.studyNext} onPress={() => void finish()} />
      </Split>
    </article>
  );
}
