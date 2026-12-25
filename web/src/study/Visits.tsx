import { useEffect, useState } from 'react';
import { fieldworkTexts } from '../i18n/fieldwork';
import { useT } from '../i18n/LanguageProvider';
import { fetchVisits, type StudyVisit, type StudyVisits } from './studyClient';

const refreshMs = 15_000;
const hereMs = 60_000; // an open page asks every 15 s
const first = 50;
const mostRested = 8;

/** For the admin: who of the research team was here, when, and what they downloaded. */
export function Visits({ online }: { online: boolean }) {
  const { lang } = useT();
  const text = fieldworkTexts[lang];
  const [visits, setVisits] = useState<StudyVisits | null>(null);
  const [failed, setFailed] = useState(false);
  const [all, setAll] = useState(false);
  const [only, setOnly] = useState<string | null>(null); // one account, to follow one person's visit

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
  const stayed = (v: StudyVisit) => (v.until ? Math.floor((Date.parse(v.until) - Date.parse(v.at)) / 60_000) : 0);
  const what = (v: StudyVisit) => {
    const minutes = stayed(v);
    return `${text.visitKinds[v.kind](v.detail, v.times)}${minutes >= 1 ? ` · ${text.visitStayed(text.visitSpan(minutes))}` : ''}`;
  };
  const looked = visits ? visits.last.filter((v) => (only === null || v.account === only) && (visits.attention?.[v.account]?.length ?? 0) > 0) : [];
  const lines = visits ? visits.all.filter((v) => only === null || v.account === only) : [];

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
              <li key={v.account} data-chosen={only === v.account || undefined}>
                <strong>{who(v)}</strong>
                {Date.now() - Date.parse(v.at) < hereMs ? <span className="visit-here">{text.visitHere}</span> : <time dateTime={v.at}>{when(v.at)}</time>}
                {(v.minutes ?? 0) >= 1 && <span className="visit-total">{text.visitTotal(text.visitSpan(v.minutes!))}</span>}
                <button type="button" className="btn visit-only" aria-pressed={only === v.account} onClick={() => setOnly(only === v.account ? null : v.account)}>
                  {text.visitOnly(who(v) ?? '')}
                </button>
              </li>
            ))}
          </ul>
          <h3>{text.lookedTitle}</h3>
          <p className="muted small">{text.lookedNote}</p>
          {looked.length === 0 && <p>{text.lookedNone}</p>}
          {looked.map((v) => (
            <details key={v.account} className="looked" open={v.account !== '' || undefined}>
              <summary>{who(v)}</summary>
              <ul>
                {visits.attention?.[v.account]?.map((p) => (
                  <li key={p.place}>
                    <p>
                      <strong>{text.visitPlaces[p.place] ?? p.place}</strong> <span className="visit-total">{text.lookedSpan(p.seconds)}</span>
                    </p>
                    {p.rested.length > 0 && (
                      <ol>
                        {p.rested.slice(0, mostRested).map((r) => (
                          <li key={r.name}>
                            {r.name} <span className="muted">{text.lookedRested(text.lookedSpan(r.seconds), r.times)}</span>
                          </li>
                        ))}
                      </ol>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          ))}
          <div className="visits-head">
            <h3>{only === null ? text.visitsAll : `${text.visitsAll} · ${who(visits.last.find((v) => v.account === only) ?? { account: only, name: '' })}`}</h3>
            {only !== null && (
              <button type="button" className="btn" onClick={() => setOnly(null)}>
                {text.visitEverybody}
              </button>
            )}
          </div>
          <ul className="visits">
            {(all ? lines : lines.slice(0, first)).map((v, i) => (
              <li key={`${v.at}-${i}`} data-wrong={v.kind === 'WrongPassword' || undefined}>
                <time dateTime={v.at}>{when(v.at)}</time>
                <strong>{who(v)}</strong>
                <span>{what(v)}</span>
              </li>
            ))}
          </ul>
          {!all && lines.length > first && (
            <button type="button" className="btn" onClick={() => setAll(true)}>
              {text.visitsMore(lines.length)}
            </button>
          )}
        </>
      )}
    </section>
  );
}
