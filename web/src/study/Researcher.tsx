import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import { fieldworkTexts } from '../i18n/fieldwork';
import { useT } from '../i18n/LanguageProvider';
import { Experts } from './Experts';
import { People } from './People';
import { Report } from './Report';
import { fetchStudy, type StudyAnalysis, type StudyOverview } from './studyClient';

const refreshMs = 15_000;
const tabs = ['people', 'experts', 'report'] as const;

interface ResearcherProps {
  onOpen: (sessionId: string) => void;
  /** This is a tablet or phone: the server shows the researcher's side only to its own computer. */
  onRemote?: () => void;
}

/** The researcher's screen: participants, expert answers and the report. It keeps itself up to date. */
export function Researcher({ onOpen, onRemote }: ResearcherProps) {
  const { t, lang } = useT();
  const text = fieldworkTexts[lang];
  const [overview, setOverview] = useState<StudyOverview | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [tab, setTab] = useState<(typeof tabs)[number]>('people');
  const [analysis, setAnalysis] = useState<StudyAnalysis | null>(null); // here, so another tab does not cost a new run

  const load = useCallback(async () => {
    try {
      setOverview(await fetchStudy());
      setLoadFailed(false);
    } catch (e) {
      if (e instanceof ApiError && e.status === 403 && onRemote) {
        onRemote();
      } else {
        setLoadFailed(true);
      }
    }
  }, [onRemote]);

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

  const names = { people: t.studyTabPeople, experts: text.tabExperts, report: t.studyTabReport };
  return (
    <div className="study-researcher">
      <div className="study-tabs">
        <div className="seg" role="group" aria-label={t.studyTabs}>
          {tabs.map((name) => (
            <button key={name} type="button" aria-pressed={tab === name} onClick={() => setTab(name)}>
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
        </p>
      </div>
      {overview.madeUp && tab !== 'report' && (
        <p className="made-up" role="note">
          {text.madeUp}
        </p>
      )}
      {tab === 'report' ? <Report analysis={analysis} onAnalysis={setAnalysis} /> : tab === 'experts' ? <Experts booklets={overview.balance.booklets.length} /> : <People overview={overview} onOpen={onOpen} onChanged={load} />}
    </div>
  );
}
