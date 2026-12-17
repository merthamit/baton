import { aboutTexts } from '../i18n/about';
import { useT } from '../i18n/LanguageProvider';
import type { StudyOverview } from './studyClient';

/**
 * What Baton is, for somebody who opens it for the first time. It tells that half of the alerts are wrong, so it is part of
 * the researcher's screen, which the server shows only on its own computer.
 */
export function About({ overview, onGo }: { overview: StudyOverview; onGo: (tab: 'people' | 'experts' | 'report') => void }) {
  const { lang } = useT();
  const text = aboutTexts[lang];
  return (
    <article className="about">
      <header className="about-head">
        <h1>{text.tab}</h1>
        <p>{text.lead}</p>
        <p className="about-question">{text.question}</p>
      </header>
      <p className="about-secret" role="note">
        {text.secret}
      </p>

      <section>
        <h2>{text.problemTitle}</h2>
        {text.problem.map((p) => (
          <p key={p}>{p}</p>
        ))}
      </section>

      <section>
        <h2>{text.screensTitle}</h2>
        <p>{text.screensNote}</p>
        <ul className="about-screens">
          {text.screens.map((s) => (
            <li key={s.name}>
              <h3>{s.name}</h3>
              <div className="about-mock" aria-hidden="true">
                <span className="about-score">
                  NEWS2 <b>2</b>
                </span>
                {s.cue && (
                  <span className="about-cue">
                    {s.cue}
                    <span className="cue-strength">
                      {[1, 2, 3].map((n) => (
                        <span key={n} data-on={n <= s.level || undefined} />
                      ))}
                    </span>
                    <b>{s.word}</b>
                  </span>
                )}
              </div>
              <p>{s.note}</p>
            </li>
          ))}
        </ul>
        <p>{text.written}</p>
      </section>

      <section>
        <h2>{text.stepsTitle}</h2>
        <ol>
          {text.steps(overview.casesEach).map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
      </section>

      <section className="about-trick">
        <h2>{text.trickTitle}</h2>
        {text.trick.map((p) => (
          <p key={p}>{p}</p>
        ))}
      </section>

      <section>
        <h2>{text.keyTitle}</h2>
        <p>{text.key}</p>
      </section>

      <section>
        <h2>{text.readTitle}</h2>
        <p>{text.readNote}</p>
        <ul className="bars">
          {text.bars.map((b) => (
            <li key={b.name}>
              <span className="bar-name">{b.name}</span>
              <span className="bar-track" aria-hidden="true">
                <span className="bar" style={{ width: `${b.value}%` }} />
              </span>
              <span className="bar-value">{text.percent(b.value)}</span>
            </li>
          ))}
        </ul>
        <p>{text.read}</p>
      </section>

      <section>
        <h2>{text.aimTitle}</h2>
        <ul>
          {text.aim.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      </section>

      <section>
        <h2>{text.notTitle}</h2>
        <ul>
          {text.not(overview.online).map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      </section>

      <section className="about-sources">
        <h2>{text.sourcesTitle}</h2>
        <p>{text.sourcesNote}</p>
        <dl>
          {text.sources.map((x) => (
            <div key={x.what}>
              <dt>{x.what}</dt>
              <dd>{x.cite}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section>
        <h2>{text.nextTitle}</h2>
        <ol className="about-next">
          {text.next(overview.target).filter((n) => overview.role !== 'Viewer' || n.tab === 'report').map((n) => (
            <li key={n.tab}>
              <button type="button" className="btn no-print" onClick={() => onGo(n.tab)}>
                {n.go}
              </button>
              <span>{n.text}</span>
            </li>
          ))}
        </ol>
        {lang === 'tr' && overview.role !== 'Viewer' && (
          <p className="guide-links no-print">
            <a href="/arastirmaci-kilavuzu.html" target="_blank" rel="noreferrer">
              {text.guide}
            </a>
          </p>
        )}
      </section>
    </article>
  );
}
