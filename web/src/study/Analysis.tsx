import { useEffect, useState } from 'react';
import { analysisTexts, type AnalysisText } from '../i18n/analysis';
import { fieldworkTexts } from '../i18n/fieldwork';
import { useT } from '../i18n/LanguageProvider';
import { Checks } from './Checks';
import { fetchProgress, runAnalysis, screenOf, tablesUrl, type StudyAnalysis, type StudyCondition, type StudyProgress, type StudyReport, type StudyTest, type StudyTestLabel } from './studyClient';

const marks = [0.05, 0.1, 0.25, 0.5, 1, 2, 4, 10, 20];
const groups: StudyTestLabel[] = ['primary', 'secondary', 'robustness', 'assumption', 'exploratory', 'described'];
const notNeeded = ['no_ai', 'none_removed'];
const limit = 0.05;

type Estimated = StudyTest & { estimate: number; ciLow: number; ciHigh: number };
const isEstimated = (r: StudyTest): r is Estimated => r.estimate !== null && r.ciLow !== null && r.ciHigh !== null;

/** Which way a comparison went once its corrected p is below the limit; null is unclear, never "no difference". */
function direction(r: StudyTest): 'up' | 'down' | null {
  if (r.pHolm === null || r.pHolm >= limit || r.estimate === null) {
    return null;
  }
  if (r.effect === 'ranks') {
    return r.estimate < 0 ? 'up' : r.estimate > 0 ? 'down' : null; // rank 1 is first
  }
  const same = r.effect === 'points' ? 0 : r.effect.startsWith('share') ? 0.5 : 1;
  return r.estimate > same ? 'up' : r.estimate < same ? 'down' : null;
}

function meaning(r: StudyTest, text: AnalysisText) {
  if (r.p === null) {
    return '';
  }
  if (r.test === 'residuals') {
    return r.p < limit ? text.modelDoubt : text.modelFine;
  }
  if (r.test === 'assumptions') {
    return r.p < limit ? text.doubt : text.holds;
  }
  if (r.contrast === 'overall') {
    return r.pHolm !== null && r.pHolm < limit ? text.overallFound : text.unclear;
  }
  const way = direction(r);
  return way ? text.tests[r.test][way] : text.unclear;
}

/** How far R is and about how long it still needs, asked once a second. Without an answer the bar only says that it is working. */
function Progress() {
  const { lang } = useT();
  const field = fieldworkTexts[lang];
  const [progress, setProgress] = useState<StudyProgress | null>(null);

  useEffect(() => {
    const stop = new AbortController();
    const ask = () => fetchProgress(stop.signal).then(setProgress, () => {});
    void ask();
    const timer = setInterval(() => void ask(), 1000);
    return () => {
      clearInterval(timer);
      stop.abort();
    };
  }, []);

  const percent = progress?.running ? Math.round(progress.done * 100) : 0;
  const known = progress?.running === true && progress.secondsLeft !== null;
  return (
    <div className="analysis-progress">
      <span
        className={known ? 'analysis-busy known' : 'analysis-busy'}
        role="progressbar"
        aria-label={field.progressName}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={known ? percent : undefined}
      >
        {known && <span style={{ width: `${percent}%` }} />}
      </span>
      <p>
        <strong>{known ? field.progressLeft(progress.secondsLeft!) : field.progressStart}</strong>
        {known && <span>{field.progressDone(percent)}</span>}
      </p>
      <p className="study-note">{field.progressStay}</p>
    </div>
  );
}

/** Runs every test of the analysis plan on the completed sessions; the main result first, as a chart and in numbers. */
export function Analysis({ report, result, onResult }: { report: StudyReport; result: StudyAnalysis | null; onResult: (result: StudyAnalysis | null) => void }) {
  const { t, lang } = useT();
  const text = analysisTexts[lang];
  const field = fieldworkTexts[lang];
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const locale = lang === 'tr' ? 'tr-TR' : 'en-GB';
  const num = (n: number, digits = 2) =>
    (Number(n.toFixed(digits)) || 0).toLocaleString(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }); // never "-0.0"

  const run = async () => {
    setBusy(true);
    setFailed(false);
    try {
      onResult(await runAnalysis());
    } catch {
      onResult(null);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const tests = result?.tests ?? [];
  const main = tests.filter((r) => r.test === 'main').filter(isEstimated);
  const name = (r: StudyTest) => {
    const condition = r.contrast.replace(/\|.*/, '') as StudyCondition;
    return { screen: t.studyScreenName(screenOf(condition)), cue: r.part === 'right' ? t.reportCueRight : t.reportCueWrong };
  };
  const verdict = (r: StudyTest) => {
    const way = direction(r);
    return t.analysisVerdict(way === 'up' ? 'more' : way === 'down' ? 'fewer' : 'unclear');
  };

  const warnings = tests.filter((r) => (r.test === 'assumptions' || r.test === 'residuals') && r.p !== null && r.p < limit).length;
  const left = tests.filter((r) => !r.computed && !notNeeded.includes(r.reason)).length;
  const answers = report.screens.reduce((sum, s) => sum + s.answers, 0);

  // A log axis: twice the odds and half the odds sit equally far from 1.
  const low = Math.max(0.05, Math.min(0.5, ...main.map((e) => e.ciLow)));
  const high = Math.min(20, Math.max(2, ...main.map((e) => e.ciHigh)));
  const place = (v: number) => (100 * (Math.log(Math.min(high, Math.max(low, v))) - Math.log(low))) / (Math.log(high) - Math.log(low));

  return (
    <section className="study-card analysis">
      <div className="study-sessions-head">
        <h2>{t.analysisTitle}</h2>
        <button type="button" className="btn primary no-print" disabled={busy || !report.canAnalyse} onClick={() => void run()}>
          {busy ? t.analysisRunning : result ? t.analysisAgain : t.analysisRun}
        </button>
      </div>
      <p className="study-note">{t.analysisNote}</p>
      {!report.canAnalyse && <p>{t.analysisOff}</p>}
      {result && !busy && report.answersChangedAt && Date.parse(report.answersChangedAt) > Date.parse(result.ranAt) && (
        <div className="analysis-stale" role="status">
          <p>{t.analysisStale}</p>
          <button type="button" className="btn primary no-print" onClick={() => void run()}>
            {t.analysisAgain}
          </button>
        </div>
      )}
      {busy && <Progress />}
      {failed && (
        <p className="study-error" role="alert">
          {t.analysisFailed}
        </p>
      )}

      {result && !busy && (
        <div className="analysis-result">
          <div className="analysis-interim" role="status">
            {report.madeUp && (
              <p>
                <strong>{t.reportMadeUp}</strong>
              </p>
            )}
            {report.plan && result.participants < report.plan.participants && <p>{t.analysisInterim(result.participants, report.plan.participants)}</p>}
            <p>{text.draft}</p>
          </div>
          <section className="in-short" aria-labelledby="in-short">
            <h3 id="in-short">{field.summaryTitle}</h3>
            <p>{field.summaryLead(num(result.participants, 0), num(answers, 0))}</p>
            <ul>
              {main.map((e) => {
                const way = direction(e);
                return (
                  <li key={`${e.part}/${e.contrast}`}>
                    {field.summaryMain(e.contrast.charAt(0), e.part === 'right', way === 'up' ? 'more' : way === 'down' ? 'fewer' : 'unclear', num(e.estimate))}
                  </li>
                );
              })}
              <li>{field.summaryWarn(warnings)}</li>
              {left > 0 && <li>{field.summaryLeft(left)}</li>}
            </ul>
          </section>
          {main.length > 0 && (
            <>
              <ul className="effects">
                {main.map((e) => (
                  <li key={`${e.part}/${e.contrast}`}>
                    <span className="bar-name">
                      {name(e).screen}
                      <small>{name(e).cue}</small>
                    </span>
                    <span className="effect-track" aria-hidden="true">
                      <span className="effect-one" style={{ left: `${place(1)}%` }} />
                      <span className="effect-range" style={{ left: `${place(e.ciLow)}%`, right: `${100 - place(e.ciHigh)}%` }} />
                      <span className="effect-dot" style={{ left: `${place(e.estimate)}%` }} />
                    </span>
                    <strong>{verdict(e)}</strong>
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
            </>
          )}
          <p className="study-note small">{text.reading}</p>

          {groups.map((group) => (
            <section key={group} className="plan-group">
              <h3>{text.groups[group].title}</h3>
              <p className="study-note">{text.groups[group].note}</p>
              {tests
                .filter((r, i) => r.label === group && tests.findIndex((x) => x.test === r.test) === i)
                .map((first) => (
                  <TestResult key={first.test} first={first} rows={tests.filter((r) => r.test === first.test)} text={text} num={num} />
                ))}
            </section>
          ))}
          <Checks points={result.checks} num={num} />
          <p className="study-actions no-print">
            <a className="btn" href={tablesUrl} download>
              {field.tables}
            </a>
          </p>
          <p className="study-note small">
            {t.analysisRan(result.participants, new Date(result.ranAt).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' }))}
          </p>
        </div>
      )}
    </section>
  );
}

interface TestResultProps {
  /** Any row of the test; they share its name and label. */
  first: StudyTest;
  rows: StudyTest[];
  text: AnalysisText;
  num: (n: number, digits?: number) => string;
}

function TestResult({ first, rows, text, num }: TestResultProps) {
  const { lang } = useT();
  const field = fieldworkTexts[lang];
  const partName = (part: string) => text.parts[part] ?? field.panels[part];
  const { asks, how } = text.tests[first.test];
  const tested = first.label !== 'described';
  const basis = rows.find((r) => r.people !== null);
  // "F(4, 1723.0) = 0.50" comes from R as text: whole numbers without ".0", and in Turkish a comma for decimals.
  const figures = (statistic: string) => {
    const short = statistic.replace(/(\d)\.0(?!\d)/g, '$1');
    return lang === 'tr' ? short.replace(/(\d)\.(\d)/g, '$1,$2').replace(/, (?=\d)/g, '; ') : short;
  };
  const singular = rows.some((r) => r.computed && r.detail.includes('singular'));

  const side = (key: string) => (key === 'overall' ? text.overall : (text.sides[key] ?? key));
  const pText = (p: number | null) => (p === null ? '–' : p < 0.001 ? `< ${num(0.001, 3)}` : num(p, 3));
  const value = (r: StudyTest, n: number) =>
    r.effect.startsWith('share') ? num(100 * n, 0) : num(n, r.effect === 'ranks' || r.effect === 'points' || r.effect === 'mean' ? 1 : 2);
  const effect = (r: StudyTest) => {
    if (r.estimate === null || r.effect === '' || r.effect === 'overall') {
      return '–';
    }
    const words = text.effects[r.effect](value(r, r.estimate));
    return isEstimated(r) ? `${words} (${value(r, r.ciLow)} – ${value(r, r.ciHigh)})` : words;
  };
  const why = (r: StudyTest) => {
    const detail = r.reason === 'no_package' || r.reason === 'not_fitted' ? ` (${r.detail})` : '';
    return `${notNeeded.includes(r.reason) ? text.notNeeded : text.notComputed}: ${text.reasons[r.reason] ?? r.reason}${detail}`;
  };

  return (
    <article className="plan-test">
      <header>
        <h4>{asks}</h4>
        <p className="study-note small">{how}</p>
        {basis?.people && <p className="study-note small">{text.basis(basis.people, tested ? basis.answers : null)}</p>}
      </header>
      {rows.length === 1 && !first.computed ? (
        <p>{why(first)}</p>
      ) : (
        <div className="plan-numbers">
          <table className="study-table plan-table">
            <thead>
              <tr>
                <th scope="col">{text.colCompared}</th>
                <th scope="col">{text.colEffect}</th>
                {tested && (
                  <>
                    <th scope="col">{text.colP}</th>
                    <th scope="col">{text.colHolm}</th>
                    <th scope="col">{text.colMeaning}</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.part}/${r.contrast}`}>
                  <th scope="row">
                    {r.contrast.split('|').map(side).join(' ↔ ')}
                    {partName(r.part) && <small>{partName(r.part)}</small>}
                  </th>
                  {r.computed ? (
                    <>
                      <td>
                        {effect(r)}
                        {r.statistic !== '' && <small>{figures(r.statistic)}</small>}
                        {r.sd !== null && <small>{text.effects.sd(num(r.sd, 1))}</small>}
                      </td>
                      {tested && (
                        <>
                          <td data-label={text.colP}>{pText(r.p)}</td>
                          <td data-label={text.colHolm}>{pText(r.pHolm)}</td>
                          <td className="plan-meaning" data-found={r.pHolm !== null && r.pHolm < limit}>
                            {meaning(r, text)}
                          </td>
                        </>
                      )}
                    </>
                  ) : (
                    <td colSpan={tested ? 4 : 1}>{why(r)}</td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {singular && <p className="study-note small">{text.singular}</p>}
        </div>
      )}
    </article>
  );
}
