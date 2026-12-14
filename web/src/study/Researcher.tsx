import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import { aboutTexts } from '../i18n/about';
import { fieldworkTexts } from '../i18n/fieldwork';
import { useT } from '../i18n/LanguageProvider';
import { About } from './About';
import { Experts } from './Experts';
import { People } from './People';
import { Report } from './Report';
import { fetchStudy, signOut, type StudyAnalysis, type StudyOverview } from './studyClient';

const refreshMs = 15_000;
const aboutRead = 'baton.aboutRead';
const tabs = ['about', 'people', 'experts', 'report'] as const;

interface ResearcherProps {
  onOpen: (sessionId: string) => void;
  /** This is a tablet or phone: the server shows the researcher's side only to its own computer. */
  onRemote?: () => void;
  /** Baton is on the web and nobody has signed in here, or the sign-in has ended. */
  onSignIn?: () => void;
}

/** The researcher's screen: participants, expert answers and the report. It keeps itself up to date. */
export function Researcher({ onOpen, onRemote, onSignIn }: ResearcherProps) {
  const { t, lang } = useT();
  const text = fieldworkTexts[lang];
  const [overview, setOverview] = useState<StudyOverview | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [tab, setTab] = useState<(typeof tabs)[number]>('people');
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
        onSignIn();
      } else {
        setLoadFailed(true);
      }
    }
  }, [onRemote, onSignIn]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => document.visibilityState === 'visible' && void load(), refreshMs);
    return () => clearInterval(timer);
  }, [load]);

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

  const open = (next: (typeof tabs)[number]) => {
    if (next === 'about') {
      localStorage.setItem(aboutRead, 'yes');
      setInvite(false);
    }
    setTab(next);
    if (tab === 'about') {
      window.scrollTo(0, 0); // its buttons are at the bottom of a long page
    }
  };
  const names = { about: aboutTexts[lang].tab, people: t.studyTabPeople, experts: text.tabExperts, report: t.studyTabReport };
  return (
    <div className="study-researcher">
      <div className="study-tabs">
        <div className="seg" role="group" aria-label={t.studyTabs}>
          {tabs.map((name) => (
            <button key={name} type="button" aria-pressed={tab === name} onClick={() => open(name)}>
              {names[name]}
            </button>
          ))}
        </div>
        <p className="muted small">
          {t.studyFileLine(overview.studyId, overview.version, overview.caseCount)} · {text.approvedTitle}: {text.approved(overview.approved, overview.caseCount)}
        </p>
        <p className="guide-links small no-print">
          <a href="/arastirmaci-kilavuzu.html" target="_blank" rel="noreferrer">
            {text.guideLink}
          </a>
          <a href="/hemsire-kilavuzu.html" target="_blank" rel="noreferrer">
            {text.guideNurse}
          </a>
          {overview.online && (
            <button type="button" className="link-button" onClick={() => void signOut().finally(load)}>
              {text.signOut}
            </button>
          )}
        </p>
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
      {tab === 'about' ? <About overview={overview} onGo={open} /> : tab === 'report' ? <Report analysis={analysis} onAnalysis={setAnalysis} /> : tab === 'experts' ? <Experts online={overview.online} /> : <People overview={overview} onOpen={onOpen} onChanged={load} />}
    </div>
  );
}
