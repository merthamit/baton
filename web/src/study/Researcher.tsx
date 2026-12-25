import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ApiError } from '../api/client';
import { aboutTexts } from '../i18n/about';
import { fieldworkTexts } from '../i18n/fieldwork';
import { useT } from '../i18n/LanguageProvider';
import { About } from './About';
import { BarMenu, personIcon } from './BarMenu';
import { Experts } from './Experts';
import { Members } from './Members';
import { People } from './People';
import { Profile } from './Profile';
import { Report } from './Report';
import { useAttention } from './attention';
import { goPlace, placeNow } from './back';
import type { Door } from './SignIn';
import { Visits } from './Visits';
import { fetchStudy, refusalOf, signOut, studyChannel, tellPlace, type StudyAnalysis, type StudyOverview } from './studyClient';

const refreshMs = 15_000;
const aboutRead = 'baton.aboutRead';
const tabs = ['about', 'people', 'experts', 'report', 'members', 'visits', 'profile'] as const;

/** Who is signed in here; nobody where Baton asks for no password. */
export interface SignedIn {
  online: boolean;
  name: string;
}

interface ResearcherProps {
  /** The opening lies over this screen: nobody is looking at it yet. */
  covered?: boolean;
  onOpen: (sessionId: string) => void;
  /** This is a tablet or phone: the server shows the researcher's side only to its own computer. */
  onRemote?: () => void;
  /** Nobody has signed in here, or the sign-in has ended. */
  onSignIn?: (door: Door) => void;
  onKnown?: (who: SignedIn | undefined) => void;
}

/** The tabs this person may open. */
const tabsOf = (overview: StudyOverview) => {
  const viewer = overview.role === 'Viewer';
  return tabs.filter((x) => (x === 'members' ? overview.online && overview.role === 'Admin' : x === 'profile' ? overview.closed : x === 'visits' ? overview.closed && overview.role === 'Admin' : !viewer || x === 'about' || x === 'report'));
};

/** The researcher's screen: participants, expert answers and the report. It keeps itself up to date. */
export function Researcher({ covered = false, onOpen, onRemote, onSignIn, onKnown }: ResearcherProps) {
  const { t, lang } = useT();
  const text = fieldworkTexts[lang];
  const [overview, setOverview] = useState<StudyOverview | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [chosen, setTab] = useState<(typeof tabs)[number]>('people');
  // The account menu sits in the top bar, which the page around this screen draws.
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [navSlot, setNavSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setSlot(document.getElementById('study-account'));
    setNavSlot(document.getElementById('study-nav'));
  }, []);
  const [invite, setInvite] = useState(() => localStorage.getItem(aboutRead) === null);
  const [analysis, setAnalysis] = useState<StudyAnalysis | null>(null); // here, so another tab does not cost a new run

  const load = useCallback(async () => {
    try {
      setOverview(await fetchStudy());
      setLoadFailed(false);
    } catch (e) {
      if (e instanceof ApiError && e.status === 403 && onRemote) {
        onRemote();
      } else if (e instanceof ApiError && e.status === 401 && onSignIn) {
        const why = refusalOf(e);
        onSignIn(why === 'choose-password' ? 'choose' : why === 'desk-sign-in' ? 'desk' : 'web');
      } else {
        setLoadFailed(true);
      }
    }
  }, [onRemote, onSignIn]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => document.visibilityState === 'visible' && void load(), refreshMs);
    // A tab that comes forward, or a sign-out in another tab, asks at once: it never shows what its visitor may no longer see.
    const shown = () => document.visibilityState === 'visible' && void load();
    document.addEventListener('visibilitychange', shown);
    const others = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(studyChannel);
    if (others) {
      others.onmessage = () => void load();
    }
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', shown);
      others?.close();
    };
  }, [load]);

  useEffect(() => {
    const back = () => setTab(tabs.find((x) => x === placeNow().tab) ?? 'people');
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);

  const closed = overview?.closed === true;
  const online = overview?.online === true;
  const name = overview?.name ?? '';
  // Which part somebody opened, for the admin's list of visits; only where people sign in.
  const shownTab = overview ? (tabsOf(overview).includes(chosen) ? chosen : 'about') : null;
  useEffect(() => {
    if (closed && shownTab && !covered) {
      void tellPlace(shownTab);
    }
  }, [closed, shownTab, covered]);
  useAttention(closed && !covered ? shownTab : null);
  useEffect(() => {
    onKnown?.(closed ? { online, name } : undefined);
  }, [onKnown, closed, online, name]);

  if (loadFailed) {
    return (
      <div className="alert" role="alert">
        <p>{t.studyLoadError}</p>
        <button type="button" className="btn" onClick={() => void load()}>
          {t.retry}
        </button>
      </div>
    );
  }
  if (!overview) {
    return <p className="muted">{t.studyLoading}</p>;
  }

  const viewer = overview.role === 'Viewer';
  const mine = tabsOf(overview);
  const tab = mine.includes(chosen) ? chosen : 'about';

  // The computer goes to the nurse now: first it forgets who signed in.
  const handOver = (id: string, keep = false) => {
    if (overview.closed && !keep) {
      signOut().then(() => onOpen(id), () => setLoadFailed(true));
    } else {
      onOpen(id);
    }
  };
  const open = (next: (typeof tabs)[number]) => {
    if (next === 'about') {
      localStorage.setItem(aboutRead, 'yes');
      setInvite(false);
    }
    if (next !== tab) {
      goPlace({ inside: true, tab: next });
    }
    setTab(next);
    if (tab === 'about') {
      window.scrollTo(0, 0); // its buttons are at the bottom of a long page
    }
  };
  const names = { about: aboutTexts[lang].tab, people: t.studyTabPeople, experts: text.tabExperts, report: t.studyTabReport, members: text.tabMembers(overview.waiting), visits: text.tabVisits, profile: text.profileTitle };
  const places = (
    <nav className="study-tabs" aria-label={t.studyTabs}>
      <div className="seg seg-tabs bar-tabs" role="group" aria-label={t.studyTabs}>
        {mine.filter((x) => x !== 'profile').map((name) => (
          <button key={name} type="button" aria-pressed={tab === name} onClick={() => open(name)}>
            {names[name]}
          </button>
        ))}
      </div>
    </nav>
  );
  return (
    <div className="study-researcher">
      <div className="study-tabs-holder">
        {navSlot ? createPortal(places, navSlot) : places}
        {overview.closed &&
          slot &&
          createPortal(
            <BarMenu label={text.myAccount} icon={personIcon} className="account">
              {(close) => (
                <div className="account-items">
                  <p className="account-who">{text.openingWho(overview.name || (overview.online ? text.visitAdmin : text.visitDesk))}</p>
                  <button type="button" className="menu-item" aria-current={tab === 'profile' ? 'page' : undefined} onClick={() => { close(); open('profile'); }}>
                    {text.profileTitle}
                  </button>
                  <button type="button" className="menu-item menu-out" onClick={() => void signOut().finally(load)}>
                    {overview.online ? text.signOut : text.lock}
                  </button>
                </div>
              )}
            </BarMenu>,
            slot,
          )}
      </div>
      <div className="study-file-line">
        <p className="muted small">
          {t.studyFileLine(overview.studyId, overview.version, overview.caseCount)} · {text.approvedTitle}: {text.approved(overview.approved, overview.caseCount)}
        </p>
        <p className="guide-links small no-print">
          {!viewer && (
            <a href="/arastirmaci-kilavuzu.html" target="_blank" rel="noreferrer" onClick={() => overview.closed && void tellPlace('guide')}>
              {text.guideLink}
            </a>
          )}
          <a href="/hemsire-kilavuzu.html" target="_blank" rel="noreferrer" onClick={() => overview.closed && void tellPlace('nurse-guide')}>
            {text.guideNurse}
          </a>
        </p>
        {overview.closed && overview.role !== 'Admin' && <p className="muted small no-print">{text.watched}</p>}
      </div>
      {invite && tab === 'people' && (
        <div className="about-invite no-print">
          <p>{aboutTexts[lang].invite}</p>
          <button type="button" className="btn primary" onClick={() => open('about')}>
            {aboutTexts[lang].inviteGo}
          </button>
        </div>
      )}
      {overview.madeUp && tab !== 'report' && tab !== 'about' && (
        <p className="made-up" role="note">
          {text.madeUp}
        </p>
      )}
      {tab === 'profile' ? <Profile overview={overview} onChanged={load} /> : tab === 'visits' ? <Visits online={overview.online} /> : tab === 'members' ? <Members onChanged={load} /> : tab === 'about' ? <About overview={overview} onGo={open} /> : tab === 'report' ? <Report analysis={analysis} onAnalysis={setAnalysis} /> : tab === 'experts' ? <Experts online={overview.online} /> : <People overview={overview} onOpen={handOver} onChanged={load} />}
    </div>
  );
}
