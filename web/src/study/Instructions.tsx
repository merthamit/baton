import { useT } from '../i18n/LanguageProvider';
import { Tablets } from './Blister';
import { News2Text } from './News2Info';
import { Split } from './Split';

/**
 * What the screens show, before practice. That cues can be wrong is said here once for both, so neither card carries a
 * warning the other lacks; how often they are wrong is not said. The AI is mentioned only to those who will see it.
 */
export function Instructions({ withAi, onDone }: { withAi: boolean; onDone: () => void }) {
  const { t } = useT();
  return (
    <article className="study-case">
      <Split title={t.studyHowTitle} art={<Tablets name="learn" />}>
        <section className="news2-intro">
          <News2Text level="h3" />
          <p>{t.studyHowNews2}</p>
        </section>
        <ul className="study-how">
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
      </Split>
    </article>
  );
}
