import { useRef } from 'react';
import { aboutTexts } from '../i18n/about';
import { useT } from '../i18n/LanguageProvider';
import { useSeen } from './motion';
import { Proofs } from './Proofs';
import type { StudyOverview } from './studyClient';

/**
 * What Baton is, for somebody who opens it for the first time. It tells that half of the alerts are wrong, so it is part of
 * the researcher's screen, which the server shows only on its own computer.
 */
export function About({ overview, onGo }: { overview: StudyOverview; onGo: (tab: 'people' | 'experts' | 'report') => void }) {
  const { lang } = useT();
  const text = aboutTexts[lang];
  const [bars, seen] = useSeen<HTMLUListElement>();
  const contents = useRef<HTMLHeadingElement>(null);
  const parts = useRef(new Map<string, HTMLHeadingElement>());
  const titles = [
    text.problemTitle,
    text.screensTitle,
    text.stepsTitle,
    text.trickTitle,
    text.keyTitle,
    text.readTitle,
    text.aimTitle,
    text.notTitle,
    text.sourcesTitle,
    text.nextTitle,
    ...(overview.role === 'Viewer' ? [] : [text.askTitle]),
  ];

  // Not links with a #: they would put a step in the history, and Back is for leaving the page.
  const goTo = (to: HTMLElement | null | undefined) => {
    to?.focus({ preventScroll: true });
    to?.scrollIntoView({ block: 'start' }); // at once: gliding over the whole page takes long and can stop half way
  };
  const heading = (title: string) => (
    <div className="about-title">
      <h2
        tabIndex={-1}
        ref={(at) => {
          if (at) {
            parts.current.set(title, at);
          }
        }}
      >
        {title}
      </h2>
      <button type="button" className="about-back no-print" onClick={() => goTo(contents.current)}>
        <span aria-hidden="true">↑ </span>
        {text.contentsTitle}
      </button>
    </div>
  );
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

      <nav className="about-contents no-print" aria-label={text.contentsTitle}>
        <h2 tabIndex={-1} ref={contents}>
          {text.contentsTitle}
        </h2>
        <ol className="about-list">
          {titles.map((title) => (
            <li key={title}>
              <button type="button" onClick={() => goTo(parts.current.get(title))}>
                {title}
              </button>
            </li>
          ))}
        </ol>
      </nav>

      <section>
        {heading(text.problemTitle)}
        {text.problem.map((p) => (
          <p key={p}>{p}</p>
        ))}
      </section>

      <section>
        {heading(text.screensTitle)}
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
        {heading(text.stepsTitle)}
        <ol>
          {text.steps(overview.casesEach).map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
      </section>

      <section className="about-trick">
        {heading(text.trickTitle)}
        {text.trick.map((p) => (
          <p key={p}>{p}</p>
        ))}
      </section>

      <section>
        {heading(text.keyTitle)}
        <p>{text.key}</p>
      </section>

      <section>
        {heading(text.readTitle)}
        <p>{text.readNote}</p>
        <ul ref={bars} className="bars" data-seen={seen}>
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
        {heading(text.aimTitle)}
        <ul>
          {text.aim.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      </section>

      <section>
        {heading(text.notTitle)}
        <ul>
          {text.not(overview.online).map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      </section>

      <section className="about-sources">
        {heading(text.sourcesTitle)}
        <p>{text.sourcesNote}</p>
        <Proofs />
        <p className="proof-validity">{text.validity}</p>
      </section>

      <section>
        {heading(text.nextTitle)}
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

      {overview.role !== 'Viewer' && (
        <section>
          {heading(text.askTitle)}
          <ol>
            {text.ask(overview.target, overview.casesEach).map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ol>
        </section>
      )}
    </article>
  );
}
