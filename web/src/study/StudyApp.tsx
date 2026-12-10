import { useEffect, useState } from 'react';
import { LanguageToggle, useT } from '../i18n/LanguageProvider';
import { ThemeToggle } from '../ui/ThemeToggle';
import { Participant } from './Participant';
import { Researcher } from './Researcher';
import '../board/board.css';
import '../board/layout.css';
import '../patient/patient.css';
import './study.css';

const sessionPattern = /^[0-9a-f]{32}$/;

/** The participant's session id from ?session=, or undefined on the researcher's screen. */
export function readSession(search: string): string | undefined {
  const id = new URLSearchParams(search).get('session') ?? undefined;
  return id && sessionPattern.test(id) ? id : undefined;
}

/**
 * Study mode (WP2) at /study: its own page with no board, modes or live feed. Without ?session= it is the researcher's
 * screen; with it, the participant's flow. The researcher opens a session in the same tab and hands the device over.
 */
export function StudyApp() {
  const { t } = useT();
  const [session, setSession] = useState(() => readSession(window.location.search));

  useEffect(() => {
    const back = () => setSession(readSession(window.location.search));
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);

  // The participant's tab never names the researcher's screen.
  useEffect(() => {
    document.title = session ? 'Baton' : `Baton · ${t.studyResearcherTitle}`;
  }, [session, t]);

  const open = (id: string) => {
    window.history.pushState(null, '', `${window.location.pathname}?session=${id}`);
    setSession(id);
  };

  return (
    <div className="wrap study">
      <p className="synthetic-strip">
        <strong>{t.studyNotice}</strong>
      </p>
      <header className="appbar">
        <div className="brand">
          <svg className="mark" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
            <path d="M5 19 19 5" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" />
            <circle cx="5" cy="19" r="2.6" fill="currentColor" />
          </svg>
          <h1>{session ? t.appName : t.studyResearcherTitle}</h1>
        </div>
        <div className="appbar-tools">
          <LanguageToggle />
          <ThemeToggle />
        </div>
      </header>
      <main className="study-main">{session ? <Participant sessionId={session} /> : <Researcher onOpen={open} />}</main>
    </div>
  );
}
