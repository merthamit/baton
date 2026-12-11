import { useState } from 'react';
import { ApiError } from '../api/client';
import { useT } from '../i18n/LanguageProvider';
import { runAnalysis, screenOf, type StudyAnalysis, type StudyCondition, type StudyEffect, type StudyReport } from './studyClient';

const marks = [0.05, 0.1, 0.25, 0.5, 1, 2, 4, 10, 20];

/** Runs the preregistered R model on the completed sessions and shows each cue against the NEWS2 only screen. */
export function Analysis({ report }: { report: StudyReport }) {
  const { t, lang } = useT();
  const [result, setResult] = useState<StudyAnalysis | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const locale = lang === 'tr' ? 'tr-TR' : 'en-GB';
  const num = (n: number, digits = 2) => n.toLocaleString(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const tooFew = t.analysisTooFew(report.analysisNeeds, report.completed);
  const blocked = !report.canAnalyse ? t.analysisOff : report.completed < report.analysisNeeds ? tooFew : null;

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      setResult(await runAnalysis());
    } catch (e) {
      setResult(null);
      setError(e instanceof ApiError && e.type === 'too-few' ? tooFew : t.analysisFailed);
    } finally {
      setBusy(false);
    }
  };

  const name = (e: StudyEffect) => {
    const [condition, cue] = e.term.split('-');
    return { screen: t.studyScreenName(screenOf(condition as StudyCondition)), cue: cue === 'correct' ? t.reportCueRight : t.reportCueWrong };
  };
  const verdict = (e: StudyEffect) => (e.ciLow > 1 ? 'more' : e.ciHigh < 1 ? 'fewer' : 'unclear');

  // A log axis: twice the odds and half the odds sit equally far from 1.
  const effects = result?.effects ?? [];
  const low = Math.max(0.05, Math.min(0.5, ...effects.map((e) => e.ciLow)));
  const high = Math.min(20, Math.max(2, ...effects.map((e) => e.ciHigh)));
  const place = (v: number) => (100 * (Math.log(Math.min(high, Math.max(low, v))) - Math.log(low))) / (Math.log(high) - Math.log(low));

  return (
    <section className="study-card analysis">
      <div className="study-sessions-head">
        <h2>{t.analysisTitle}</h2>
        <button type="button" className="btn primary no-print" disabled={busy || blocked !== null} onClick={() => void run()}>
          {busy ? t.analysisRunning : result ? t.analysisAgain : t.analysisRun}
        </button>
      </div>
      <p className="study-note">{t.analysisNote}</p>
      {blocked && <p>{blocked}</p>}
      {busy && <span className="analysis-busy" aria-hidden="true" />}
      {error && (
        <p className="study-error" role="alert">
          {error}
        </p>
      )}

      {result && !busy && (
        <div className="analysis-result" role="status">
          {report.plan && result.participants < report.plan.participants && (
            <p className="analysis-interim">{t.analysisInterim(result.participants, report.plan.participants)}</p>
          )}
          <ul className="effects">
            {effects.map((e) => (
              <li key={e.term}>
                <span className="bar-name">
                  {name(e).screen}
                  <small>{name(e).cue}</small>
                </span>
                <span className="effect-track" aria-hidden="true">
                  <span className="effect-one" style={{ left: `${place(1)}%` }} />
                  <span className="effect-range" style={{ left: `${place(e.ciLow)}%`, right: `${100 - place(e.ciHigh)}%` }} />
                  <span className="effect-dot" style={{ left: `${place(e.oddsRatio)}%` }} />
                </span>
                <strong>{t.analysisVerdict(verdict(e))}</strong>
              </li>
            ))}
            <li className="effect-axis" aria-hidden="true">
              <span />
              <span className="effect-track">
                {marks
                  .filter((m) => m >= low && m <= high)
                  .map((m) => (
                    <span key={m} style={{ left: `${place(m)}%` }}>
                      {m.toLocaleString(locale)}
                    </span>
                  ))}
              </span>
              <span />
            </li>
          </ul>
          <p className="study-note small">{t.analysisReading}</p>

          <div className="tablewrap">
            <table className="study-table">
              <thead>
                <tr>
                  <th scope="col">{t.reportColScreen}</th>
                  <th scope="col">{t.analysisColOdds}</th>
                  <th scope="col">{t.analysisColRange}</th>
                  <th scope="col">p</th>
                  <th scope="col">{t.analysisColTime}</th>
                </tr>
              </thead>
              <tbody>
                {effects.map((e) => (
                  <tr key={e.term}>
                    <th scope="row">
                      {name(e).screen}, {name(e).cue}
                    </th>
                    <td>{num(e.oddsRatio)}</td>
                    <td>
                      {num(e.ciLow)}–{num(e.ciHigh)}
                    </td>
                    <td>{e.pValue < 0.001 ? `< ${num(0.001, 3)}` : num(e.pValue, 3)}</td>
                    <td>
                      {e.timeRatio === null || e.timeCiLow === null || e.timeCiHigh === null
                        ? '–'
                        : `${num(e.timeRatio)} (${num(e.timeCiLow)}–${num(e.timeCiHigh)})`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="study-note small">
            {t.analysisRan(result.participants, new Date(result.ranAt).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' }))}
            {result.notes !== '' && ` ${t.analysisFit(result.notes)}`}
          </p>
        </div>
      )}
    </section>
  );
}
