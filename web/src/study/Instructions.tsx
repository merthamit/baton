import { useT } from '../i18n/LanguageProvider';

/**
 * What the screens show, before practice. That cues can be wrong is said here once for both, so neither card carries a
 * warning the other lacks; how often they are wrong is not said. The AI is mentioned only to those who will see it.
 */
export function Instructions({ withAi, onDone }: { withAi: boolean; onDone: () => void }) {
  const { t } = useT();
  return (
    <article className="study-case">
      <section className="study-card">
        <h2>{t.studyHowTitle}</h2>
        <ul className="study-how">
          <li>{t.studyHowNews2}</li>
          <li>{t.studyHowConcern}</li>
          {withAi && <li>{t.studyHowAi}</li>}
          <li>
            <strong>{withAi ? t.studyHowWrongBoth : t.studyHowWrongConcern}</strong>
          </li>
          <li>{t.studyHowAnswer}</li>
          <li>{t.studyHowTime}</li>
        </ul>
        <div className="study-actions">
          <button type="button" className="btn confirm" onClick={onDone}>
            {t.studyHowDone}
          </button>
        </div>
      </section>
    </article>
  );
}
