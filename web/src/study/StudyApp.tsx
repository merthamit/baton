import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import { fieldworkTexts } from '../i18n/fieldwork';
import { LanguageToggle, useT } from '../i18n/LanguageProvider';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { ThemeToggle } from '../ui/ThemeToggle';
import { comesByAddress, goPlace, placeNow, wentWhere } from './back';
import { BarMenu, gearIcon } from './BarMenu';
import { Join, linkCode, type TeamWay } from './Join';
import { isLeft, leave, reopen } from './left';
import { Opening } from './Opening';
import { Participant } from './Participant';
import { Researcher, type SignedIn } from './Researcher';
import type { Door } from './SignIn';
import { deleteStudySession, signOut } from './studyClient';
import '../board/board.css';
import '../board/layout.css';
import './tablet.css';
import './study.css';

const sessionPattern = /^[0-9a-f]{32}$/;

/** The participant's session id from ?session=, or undefined on the researcher's screen. */
export function readSession(search: string): string | undefined {
  const id = new URLSearchParams(search).get('session') ?? undefined;
  return id && sessionPattern.test(id) ? id : undefined;
}

/** The session in the address, unless it was left in this tab. */
const openable = (search: string) => {
  const id = readSession(search);
  return id && !isLeft(id) ? id : undefined;
};

/**
 * Study mode (WP2) at /study: its own page with no board, modes or live feed. Without ?session= it is the researcher's
 * screen; with it, the participant's flow. The researcher opens a session in the same tab and hands the device over.
 * The participant can leave at any time (what is saved stays, and they can come back) or delete everything. The way home
 * is one step further on, because home shows the other participants' codes and results.
 */
export function StudyApp() {
  const { t, lang } = useT();
  const [session, setSession] = useState(() => openable(window.location.search));

  const [leaving, setLeaving] = useState<'out' | 'asking' | 'deleted' | null>(null);
  const [over, setOver] = useState(false);
  // A tablet or phone: home is the code page, never the other participants.
  // A link with a code is always for a nurse, also on a computer where somebody of the team is signed in.
  const [remote, setRemote] = useState<'tablet' | Door | null>(() => (linkCode(window.location.search) ? 'tablet' : null));
  // A nurse who came with a code in the link goes straight to the code page.
  const [opening, setOpening] = useState(() => openable(window.location.search) === undefined && linkCode(window.location.search) === undefined && (comesByAddress() || !placeNow().inside));
  const [team, setTeam] = useState<TeamWay | undefined>();
  const [known, setKnown] = useState<SignedIn | undefined>();
  const goRemote = useCallback(() => setRemote('tablet'), []);
  const own = session !== undefined || remote !== null;
  const [deleteFailed, setDeleteFailed] = useState(false);

  // The first entry says whether it was the opening, for whoever comes back to it.
  useEffect(() => {
    if (window.history.state === null || (opening && placeNow().inside)) {
      window.history.replaceState({ inside: !opening, depth: placeNow().depth }, '');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const back = () => {
      const way = wentWhere();
      const gone = readSession(window.location.search);
      // A session left in this tab is not a stop: the browser goes on past it, so that a press of Back always shows something.
      if (gone && isLeft(gone)) {
        if (way < 0 && placeNow().depth > 0) {
          window.history.back();
          return;
        }
        if (way > 0) {
          window.history.forward();
          return;
        }
      }
      const id = openable(window.location.search);
      setSession(id);
      setOpening(id === undefined && !placeNow().inside);
      setLeaving(null);
      setDeleteFailed(false);
    };
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);

  // The participant's tab never names the researcher's screen.
  useEffect(() => {
    document.title = own ? 'Baton' : `Baton · ${t.studyResearcherTitle}`;
  }, [own, t]);

  const go = (id?: string) => {
    if (id) {
      reopen(id);
    } else if (session) {
      leave(session); // the next nurse on this tablet cannot go back into it
    }
    goPlace({ inside: true }, id ? `${window.location.pathname}?session=${id}` : window.location.pathname);
    setSession(id);
    setLeaving(null);
    setDeleteFailed(false);
    setOver(false);
  };

  const enter = (way?: TeamWay) => {
    setTeam(way);
    setOpening(false);
    goPlace({ inside: true });
  };

  const back = () => {
    if (placeNow().depth > 0) {
      window.history.back();
    } else {
      window.history.replaceState({ inside: false, depth: 0 }, '');
      setOpening(true);
    }
  };

  const remove = async (id: string) => {
    setDeleteFailed(false);
    try {
      await deleteStudySession(id);
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 404)) {
        setDeleteFailed(true);
        setLeaving(null);
        return;
      }
    }
    setLeaving('deleted');
  };

  const home = (
    <button type="button" className="btn" onClick={() => go()}>
      {t.studyHome}
    </button>
  );

  return (
    <>
    {opening && (
      <div className="study">
        <Opening
          onStart={() => enter()}
          onTeam={remote === 'web' || remote === 'desk' ? enter : undefined}
          registers={remote === 'web'}
          signedIn={remote === null ? known : undefined}
          onSignOut={() => void signOut().then(() => setRemote(known?.online ? 'web' : 'desk'), () => undefined)}
        />
      </div>
    )}
    <div className="wrap study" inert={opening}>
      <p className="synthetic-strip">
        <strong>{t.studyNotice}</strong>
      </p>
      <header className="appbar study-bar">
        <div className="bar-start">
        {!session && (
          <button type="button" className="study-back no-print" onClick={back} aria-label={fieldworkTexts[lang].back} title={fieldworkTexts[lang].back}>
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M15 5 8 12l7 7" />
            </svg>
          </button>
        )}
        <div className="brand">
          <svg className="mark" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
            <path d="M5 19 19 5" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" />
            <circle cx="5" cy="19" r="2.6" fill="currentColor" />
          </svg>
          {own ? (
            <h1>{t.appName}</h1>
          ) : (
            <h1 className="brand-two">
              <span>{t.appName}</span>
              <small>{fieldworkTexts[lang].researcherBar}</small>
            </h1>
          )}
        </div>
        </div>
        {session && !over && (leaving === null || leaving === 'asking') && (
          <div className="leave-actions">
            <button type="button" className="btn" onClick={() => setLeaving('out')}>
              {t.studyLeave}
            </button>
            <button type="button" className="btn danger-outline" onClick={() => setLeaving('asking')}>
              {t.studyDeleteMine}
            </button>
          </div>
        )}
        {!own && <div id="study-nav" className="bar-nav" />}
        <div className="bar-end no-print">
          {/* The researcher's screen puts the account menu here. */}
          {!own && <div id="study-account" className="bar-slot" />}
          <BarMenu label={fieldworkTexts[lang].settings} icon={gearIcon} className="settings">
            {() => (
              <div className="settings-rows">
                <span className="settings-name">{t.languageLabel}</span>
                <LanguageToggle />
                <span className="settings-name">{t.themeLabel}</span>
                <ThemeToggle />
              </div>
            )}
          </BarMenu>
        </div>
      </header>
      <main className="study-main">
        {deleteFailed && (
          <p className="study-error" role="alert">
            {t.studyDeleteFailed}
          </p>
        )}
        {leaving === 'out' && (
          <div className="study-end study-left">
            <p>
              <strong>{t.studyLeft}</strong>
            </p>
            <p>{t.studyLeftNote}</p>
            <div className="study-actions">
              {home}
              <button type="button" className="btn primary" onClick={() => setLeaving(null)}>
                {t.studyReturn}
              </button>
            </div>
          </div>
        )}
        {leaving === 'deleted' && (
          <div className="study-end study-left">
            <p>
              <strong>{t.studyDeleted}</strong>
            </p>
            <p>{t.studyDeletedNote}</p>
            <div className="study-actions">{home}</div>
          </div>
        )}
        {!session && (remote ? <Join key={`${remote}-${team}`} team={team} onOpen={go} door={remote === 'tablet' ? undefined : remote} onSignedIn={() => { setRemote(null); setTeam((way) => way && 'sign-in'); }} /> : <Researcher covered={opening} onOpen={go} onRemote={goRemote} onSignIn={setRemote} onKnown={setKnown} />)}
        {/* Kept while the leave page is open, so coming back finds the same case with its choices and its time. */}
        {session && leaving !== 'deleted' && (
          <div hidden={leaving === 'out'}>
            <Participant key={session} sessionId={session} away={leaving !== null} onOver={setOver} />
            {over && <div className="study-actions study-home">{home}</div>}
          </div>
        )}
      </main>
      {session && leaving === 'asking' && (
        <ConfirmDialog title={t.studyDeleteMineTitle} tone="danger" onConfirm={() => void remove(session)} onCancel={() => setLeaving(null)} />
      )}
    </div>
    </>
  );
}
