import { useId, type CSSProperties, type ReactNode } from 'react';
import { useT } from '../i18n/LanguageProvider';

interface ChoicesProps<T> {
  question: string;
  options: { value: T; label: ReactNode }[];
  value: T | null;
  onChange: (value: T) => void;
  /** Column class: choices-2, -5, -7 or -11. */
  columns: 2 | 5 | 7 | 11;
  /** Words for the two ends of a number scale. */
  ends?: [string, string];
  /** An amount: every step below the chosen one is filled too. */
  fills?: boolean;
}

/** One question answered with large press targets; nothing is chosen beforehand. */
export function Choices<T extends string | number | boolean>({ question, options, value, onChange, columns, ends, fills }: ChoicesProps<T>) {
  const id = useId();
  const chosen = options.findIndex((o) => o.value === value);
  return (
    <fieldset className="choice-group" role="radiogroup" aria-labelledby={id}>
      <legend id={id}>{question}</legend>
      <div className={`choices choices-${columns}`}>
        {options.map((o, i) => (
          <label key={String(o.value)} className="choice" data-filled={(fills && i < chosen) || undefined} style={{ '--i': i } as CSSProperties}>
            <input type="radio" name={id} checked={value === o.value} onChange={() => onChange(o.value)} />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
      {ends && (
        <div className="choice-ends muted">
          <span>{ends[0]}</span>
          <span>{ends[1]}</span>
        </div>
      )}
    </fieldset>
  );
}

interface SliderProps {
  label: string;
  low: string;
  high: string;
  value: number | undefined;
  /** How a chosen value is written, for example as a percentage. */
  format?: (value: number) => string;
  onChange: (value: number) => void;
}

/** A 0–100 slider that counts as answered only once it is touched. */
export function Slider({ label, low, high, value, format = String, onChange }: SliderProps) {
  const { t } = useT();
  const id = useId();
  // A press or key on the slider answers it even where it already stands (no change event fires at 50).
  const settle = (e: { currentTarget: HTMLInputElement }) => onChange(Number(e.currentTarget.value));
  const shown = value === undefined ? t.studyTlxUnset : format(value);
  return (
    <div className="tlx-item">
      <p id={id}>{label}</p>
      <div className="tlx-row">
        <span className="muted">{low}</span>
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={value ?? 50}
          data-unset={value === undefined || undefined}
          aria-labelledby={id}
          aria-valuetext={shown}
          onChange={settle}
          onPointerUp={settle}
          onKeyUp={settle}
        />
        <span className="muted">{high}</span>
        <output className="mono">{shown}</output>
      </div>
    </div>
  );
}

/** The message of a refused step and the one button that goes on. */
export function StepActions({ error, saving, label, onPress }: { error: string | null; saving: boolean; label: string; onPress: () => void }) {
  const { t } = useT();
  return (
    <>
      {error && (
        <p className="study-error" role="alert">
          {error}
        </p>
      )}
      <div className="study-actions">
        <button type="button" className="btn confirm" disabled={saving} onClick={onPress}>
          {saving ? t.studySaving : label}
        </button>
      </div>
    </>
  );
}
