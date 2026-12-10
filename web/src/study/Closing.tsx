import { useId, useState } from 'react';
import { useT } from '../i18n/LanguageProvider';
import { Slider, StepActions } from './fields';
import type { StudyClosing, StudyScreen } from './studyClient';

const maxText = 2000;

interface RankingProps {
  question: string;
  screens: StudyScreen[];
  value: StudyScreen[];
  onChange: (value: StudyScreen[]) => void;
}

/** Ranks the screens best first by pressing them in order. With two screens the other one fills itself; a press on a full ranking starts over. */
function Ranking({ question, screens, value, onChange }: RankingProps) {
  const { t } = useT();
  const id = useId();
  const press = (screen: StudyScreen) => {
    const before = value.length === screens.length ? [] : value;
    if (before.includes(screen)) {
      onChange(before.filter((s) => s !== screen));
      return;
    }
    const ranked = [...before, screen];
    const left = screens.filter((s) => !ranked.includes(s));
    onChange(screens.length === 2 ? [...ranked, ...left] : ranked);
  };
  return (
    <div className="choice-group" role="group" aria-labelledby={id}>
      <p id={id} className="rank-question">
        {question}
      </p>
      <div className="ranks">
        {screens.map((screen) => {
          const place = value.indexOf(screen) + 1;
          return (
            <button key={screen} type="button" className="rank" aria-pressed={place > 0} data-first={place === 1 || undefined} onClick={() => press(screen)}>
              <span className="rank-n mono">{place || '–'}</span>
              <span>{t.studyScreenName(screen)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

interface ClosingProps {
  screens: StudyScreen[];
  /** Saves the page; resolves to an error message, or null when saved. */
  onSubmit: (closing: StudyClosing) => Promise<string | null>;
}

/** The last page: which screen was better, how often the cues seemed right, how they were used. */
export function Closing({ screens, onSubmit }: ClosingProps) {
  const { t } = useT();
  const ids = { how: useId(), comments: useId() };
  const [useful, setUseful] = useState<StudyScreen[]>([]);
  const [fastest, setFastest] = useState<StudyScreen[]>([]);
  const [preferred, setPreferred] = useState<StudyScreen[]>([]);
  const [concernRight, setConcernRight] = useState<number>();
  const [aiRight, setAiRight] = useState<number>();
  const [howUsed, setHowUsed] = useState('');
  const [comments, setComments] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const sawConcern = screens.includes('Concern');
  const sawAi = screens.includes('Ai');

  const finish = async () => {
    const ranked = [useful, fastest, preferred].every((r) => r.length === screens.length);
    if (!ranked || (sawConcern && concernRight === undefined) || (sawAi && aiRight === undefined) || !howUsed.trim()) {
      setError(t.studyFillAll);
      return;
    }
    setSaving(true);
    setError(null);
    const problem = await onSubmit({
      useful,
      fastest,
      preferred,
      concernRight: concernRight ?? null,
      aiRight: aiRight ?? null,
      howUsed: howUsed.trim(),
      comments: comments.trim() || null,
    });
    setSaving(false);
    setError(problem);
  };

  const percent = { low: t.studyPercent(0), high: t.studyPercent(100), format: t.studyPercent };
  return (
    <article className="study-case">
      <section className="study-card study-answer">
        <h2>{t.studyClosingTitle}</h2>
        <p className="study-note">{t.studyClosingIntro(screens.length)}</p>
        <Ranking question={t.studyRankUseful} screens={screens} value={useful} onChange={setUseful} />
        <Ranking question={t.studyRankFastest} screens={screens} value={fastest} onChange={setFastest} />
        <Ranking question={t.studyRankPreferred} screens={screens} value={preferred} onChange={setPreferred} />
      </section>

      <section className="study-card">
        {sawConcern && <Slider label={t.studyConcernRightQ} {...percent} value={concernRight} onChange={setConcernRight} />}
        {sawAi && <Slider label={t.studyAiRightQ} {...percent} value={aiRight} onChange={setAiRight} />}
      </section>

      <section className="study-card">
        <p className="study-note">{t.studyTextNote}</p>
        <label htmlFor={ids.how} className="study-label">
          {t.studyHowUsedQ}
        </label>
        <textarea id={ids.how} className="study-input study-text" rows={3} maxLength={maxText} value={howUsed} onChange={(e) => setHowUsed(e.target.value)} />
        <label htmlFor={ids.comments} className="study-label">
          {t.studyCommentsQ}
        </label>
        <textarea
          id={ids.comments}
          className="study-input study-text"
          rows={3}
          maxLength={maxText}
          value={comments}
          onChange={(e) => setComments(e.target.value)}
        />
        <StepActions error={error} saving={saving} label={t.studyFinish} onPress={() => void finish()} />
      </section>
    </article>
  );
}
