import { useEffect, useState } from 'react';
import { fieldworkTexts } from '../i18n/fieldwork';
import { useT } from '../i18n/LanguageProvider';
import { fetchVisits, type StudyVisit, type StudyVisits } from './studyClient';

const refreshMs = 15_000;
const hereMs = 60_000; // an open page asks every 15 s
const first = 50;

/** For the admin: who of the research team was here, when, and what they downloaded. */
export function Visits({ online }: { online: boolean }) {
  const { lang } = useT();
  const text = fieldworkTexts[lang];
  const [visits, setVisits] = useState<StudyVisits | null>(null);
  const [failed, setFailed] = useState(false);
  const [all, setAll] = useState(false);

  useEffect(() => {
    let gone = false;
    const load = () =>
      fetchVisits().then(
        (v) => {
          if (!gone) {
            setVisits(v);
            setFailed(false);
          }
        },
        () => !gone && setFailed(true),
      );
    void load();
    const timer = setInterval(() => document.visibilityState === 'visible' && void load(), refreshMs);
    return () => {
      gone = true;
      clearInterval(timer);
    };
  }, []);

  const locale = lang === 'tr' ? 'tr-TR' : 'en-GB';
  const when = (iso: string) => {
    const at = new Date(iso);
    const clock = at.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
    const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 86_400_000);
    return `${days === 0 ? text.visitToday : days === 1 ? text.visitYesterday : at.toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' })} ${clock}`;
  };
  const who = (v: { account: string | null; name: string | null }) => (v.account === null ? text.visitUnknown : v.account === '' ? (online ? text.visitAdmin : text.visitDesk) : v.name);
  const what = (v: StudyVisit) => text.visitKinds[v.kind](v.detail, v.times);

  return (
    <section className="study-card">
      <h2>{text.visitsTitle}</h2>
      <p className="study-note">{online ? text.visitsNote : text.visitsDeskNote}</p>
      {failed && (
        <p className="study-error" role="alert">
          {text.failed}
        </p>
      )}
      {visits && (
        <>
          <h3>{text.visitsLast}</h3>
          <ul className="visits-last">
            {visits.last.map((v) => (
              <li key={v.account}>
                <strong>{who(v)}</strong>
                {Date.now() - Date.parse(v.at) < hereMs ? <span className="visit-here">{text.visitHere}</span> : <time dateTime={v.at}>{when(v.at)}</time>}
              </li>
            ))}
          </ul>
          <h3>{text.visitsAll}</h3>
          <ul className="visits">
            {(all ? visits.all : visits.all.slice(0, first)).map((v, i) => (
              <li key={`${v.at}-${i}`} data-wrong={v.kind === 'WrongPassword' || undefined}>
                <time dateTime={v.at}>{when(v.at)}</time>
                <strong>{who(v)}</strong>
                <span>{what(v)}</span>
              </li>
            ))}
          </ul>
          {!all && visits.all.length > first && (
            <button type="button" className="btn" onClick={() => setAll(true)}>
              {text.visitsMore(visits.all.length)}
            </button>
          )}
        </>
      )}
    </section>
  );
}
