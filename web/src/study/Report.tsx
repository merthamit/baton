import { useEffect, useState, type CSSProperties } from 'react';
import { useT } from '../i18n/LanguageProvider';
import { Analysis } from './Analysis';
import { LineChart, type Line } from './LineChart';
import { useSeen } from './motion';
import { fetchReport, screenOf, type StudyAnalysis, type ReportScreen, type ReportTally, type StudyCondition, type StudyReport } from './studyClient';

const percent = (part: number, whole: number) => Math.round((100 * part) / whole);

interface Bar {
  key: string;
  screen: string;
  cue: string | null;
  right: number;
  of: number;
}

/** Screen A, then each cue when it was right and when it was wrong: one measure, so one colour. */
function barsOf(screens: ReportScreen[], name: (s: ReportScreen) => string, cueRight: string, cueWrong: string): Bar[] {
  return screens.flatMap<Bar>((s) =>
    s.condition === 'A'
      ? [{ key: 'A', screen: name(s), cue: null, right: s.correct, of: s.answers }]
      : [
          { key: `${s.condition}-right`, screen: name(s), cue: cueRight, right: s.rightCueCorrect, of: s.rightCueAnswers },
          { key: `${s.condition}-wrong`, screen: name(s), cue: cueWrong, right: s.wrongCueCorrect, of: s.wrongCueAnswers },
        ].filter((b) => b.of > 0),
  );
}

/** The share of correct decisions after each participant, over everyone so far: the line settles as people are added. */
function runningShare(people: StudyReport['people'], condition: StudyCondition): (number | null)[] {
  let answers = 0;
  let correct = 0;
  return people.map((p) => {
    const tally = p.screens.find((s) => s.condition === condition);
    answers += tally?.answers ?? 0;
    correct += tally?.correct ?? 0;
    return answers === 0 ? null : (100 * correct) / answers;
  });
}

const share = (screens: ReportTally[], condition: StudyCondition) => {
  const tally = screens.find((s) => s.condition === condition);
  return tally && tally.answers > 0 ? (100 * tally.correct) / tally.answers : null;
};

function Bars({ bars, baseline }: { bars: Bar[]; baseline: number | null }) {
  const { t } = useT();
  const [list, seen] = useSeen<HTMLUListElement>();
  return (
    <ul ref={list} className="bars" data-seen={seen}>
      {bars.map((b, i) => {
        const value = percent(b.right, b.of);
        return (
          <li key={b.key} style={{ '--i': i } as CSSProperties}>
            <span className="bar-name">
              {b.screen}
              {b.cue && <small>{b.cue}</small>}
            </span>
            <span className="bar-track" aria-hidden="true">
              <span className="bar" style={{ width: `${value}%` }} />
              {baseline !== null && <span className="bar-base" style={{ left: `${baseline}%` }} />}
            </span>
            <span className="bar-value">
              {t.studyPercent(value)}
              <small>{t.reportOf(b.right, b.of)}</small>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** The researcher's report: the completed sessions counted and averaged by the server. Descriptive; the test is the R model. */
export function Report({ analysis, onAnalysis }: { analysis: StudyAnalysis | null; onAnalysis: (result: StudyAnalysis | null) => void }) {
  const { t, lang } = useT();
  const [report, setReport] = useState<StudyReport | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const stop = new AbortController();
    fetchReport(stop.signal).then(setReport, () => {
      if (!stop.signal.aborted) {
        setFailed(true);
      }
    });
    return () => stop.abort();
  }, []);

  if (failed) {
    return (
      <div className="alert" role="alert">
        <p>{t.studyLoadError}</p>
      </div>
    );
  }
  if (!report) {
    return <p className="muted">{t.studyLoading}</p>;
  }

  const num = (n: number) => n.toLocaleString(lang === 'tr' ? 'tr-TR' : 'en-GB', { maximumFractionDigits: 1 });
  const name = (s: ReportScreen) => t.studyScreenName(screenOf(s.condition));
  const bars = barsOf(report.screens, name, t.reportCueRight, t.reportCueWrong);
  const base = report.screens.find((s) => s.condition === 'A');
  const baseline = base ? percent(base.correct, base.answers) : null;
  const n = report.completed;
  const lines = (values: (c: StudyCondition) => Line['values']): Line[] =>
    report.screens.map((s) => ({ condition: s.condition, name: name(s), values: values(s.condition) }));
  /** The people may have grown in number since the page was opened; the report beside the analysis is asked for again. */
  const analysed = (result: StudyAnalysis | null) => {
    onAnalysis(result);
    if (result) {
      fetchReport().then(setReport, () => {}); // the analysis stands without it
    }
  };
  const newestFirst = [...report.people].reverse();
  const facts: [string, string][] = [];
  if (report.sus !== null) {
    facts.push([t.reportSus, t.reportOutOf(num(report.sus))]);
  }
  if (report.tlx !== null) {
    facts.push([t.reportTlx, t.reportOutOf(num(report.tlx))]);
  }
  if (report.concernSeemedRight !== null) {
    facts.push([t.reportConcernSeemed, t.studyPercent(Math.round(report.concernSeemedRight))]);
  }
  if (report.aiSeemedRight !== null) {
    facts.push([t.reportAiSeemed, t.studyPercent(Math.round(report.aiSeemedRight))]);
  }

  return (
    <div className="study-report">
      {report.madeUp && (
        <p className="made-up" role="note">
          {t.reportMadeUp}
        </p>
      )}
      <dl className="stat-row">
        <div>
          <dt>{t.reportCompleted}</dt>
          <dd>
            {n}
            {report.plan && <small> / {report.plan.participants}</small>}
          </dd>
          {report.plan && (
            <dd className="tile-bar" aria-hidden="true">
              <span style={{ width: `${Math.min(100, (100 * n) / report.plan.participants)}%` }} />
            </dd>
          )}
        </div>
        <div>
          <dt>{t.reportInProgress}</dt>
          <dd>{report.inProgress}</dd>
        </div>
        <div>
          <dt>{t.reportWithdrawn}</dt>
          <dd>{report.withdrawn}</dd>
        </div>
      </dl>

      {n === 0 ? (
        <section className="study-card">
          <h2>{t.reportEmptyTitle}</h2>
          <p>{t.reportEmpty}</p>
        </section>
      ) : (
        <>
          {/* The answer the study is for comes first; the pictures under it show how it was reached. */}
          <Analysis report={report} result={analysis} onResult={analysed} />

          <div className="study-pair">
            <section className="study-card">
              <h2>{t.reportGrowthTitle}</h2>
              <p className="study-note">{t.reportGrowthNote}</p>
              <LineChart
                label={t.reportGrowthTitle}
                axis={t.reportGrowthAxis}
                places={report.people.map((_, i) => String(i + 1))}
                lines={lines((c) => runningShare(report.people, c))}
              />
            </section>
            <section className="study-card">
              <h2>{t.reportOrderTitle}</h2>
              <p className="study-note">{t.reportOrderNote}</p>
              <LineChart
                label={t.reportOrderTitle}
                axis={t.reportOrderAxis}
                places={report.stretches.map((s) => (s.from === s.to ? String(s.from) : `${s.from}–${s.to}`))}
                lines={lines((c) => report.stretches.map((s) => share(s.screens, c)))}
              />
            </section>
          </div>

          <section className="study-card">
            <h2>{t.reportEachTitle}</h2>
            <div className="people-table">
              <table className="study-table">
                <thead>
                  <tr>
                    <th scope="col">{t.studyColCode}</th>
                    {report.screens.map((s) => (
                      <th scope="col" key={s.condition}>
                        {name(s)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {newestFirst.map((p, i) => (
                    <tr key={p.participant} data-target={i === 0 || undefined}>
                      <th scope="row">
                        <span className="mono">{p.participant}</span>
                        {i === 0 && <span className="target-tag">{t.reportNewest}</span>}
                      </th>
                      {report.screens.map((s) => {
                        const tally = p.screens.find((x) => x.condition === s.condition);
                        return <td key={s.condition} data-label={name(s)}>{tally ? t.reportOf(tally.correct, tally.answers) : '–'}</td>;
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="study-card">
            <h2>{t.reportCorrectTitle}</h2>
            <p className="study-note">{t.reportCorrectNote}</p>
            <Bars bars={bars} baseline={baseline} />
            {baseline !== null && bars.length > 1 && <p className="study-note small bar-key">{t.reportBaseline}</p>}
          </section>

          {report.reliance.length > 0 && (
            <section className="study-card">
              <h2>{t.relianceTitle}</h2>
              <p className="study-note">{t.relianceNote}</p>
              {report.reliance.map((r) => {
                const counted = (part: number, of: number) =>
                  of === 0 ? (
                    '–'
                  ) : (
                    <span>
                      {t.studyPercent(percent(part, of))} <small>{t.reportOf(part, of)}</small>
                    </span>
                  );
                return (
                  <table key={r.condition} className="study-table reliance">
                    <caption>{t.studyScreenName(screenOf(r.condition))}</caption>
                    <thead>
                      <tr>
                        <td />
                        <th scope="col">{t.relianceWith}</th>
                        <th scope="col">{t.relianceWithout}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <th scope="row">{t.relianceFollowed}</th>
                        <td data-label={t.relianceWith}>{counted(r.wrongFollowed, r.wrong)}</td>
                        <td data-label={t.relianceWithout}>{counted(r.wrongOnAChosen, r.wrongOnA)}</td>
                      </tr>
                      <tr>
                        <th scope="row">{t.relianceRejected}</th>
                        <td data-label={t.relianceWith}>{counted(r.rightRejected, r.right)}</td>
                        <td data-label={t.relianceWithout}>{counted(r.rightOnANotChosen, r.rightOnA)}</td>
                      </tr>
                    </tbody>
                  </table>
                );
              })}
              <p className="study-note small">{t.relianceCompare}</p>
            </section>
          )}

          <section className="study-card">
            <h2>{t.reportScreensTitle}</h2>
            <table className="study-table">
              <thead>
                <tr>
                  <th scope="col">{t.reportColScreen}</th>
                  <th scope="col">{t.reportColCorrect}</th>
                  <th scope="col">{t.reportColTime}</th>
                  <th scope="col">{t.reportColWorry}</th>
                  <th scope="col">{t.reportColConfidence}</th>
                  <th scope="col">{t.reportColUseful}</th>
                  <th scope="col">{t.reportColFastest}</th>
                  <th scope="col">{t.reportColPreferred}</th>
                </tr>
              </thead>
              <tbody>
                {report.screens.map((s) => (
                  <tr key={s.condition}>
                    <th scope="row">{name(s)}</th>
                    <td data-label={t.reportColCorrect}>{t.studyPercent(percent(s.correct, s.answers))}</td>
                    <td data-label={t.reportColTime}>{t.reportSeconds(num(s.medianSeconds))}</td>
                    <td data-label={t.reportColWorry}>{num(s.meanWorry)}</td>
                    <td data-label={t.reportColConfidence}>{num(s.meanConfidence)}</td>
                    <td data-label={t.reportColUseful}>{s.mostUseful}</td>
                    <td data-label={t.reportColFastest}>{s.fastest}</td>
                    <td data-label={t.reportColPreferred}>{s.preferred}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="study-note small">{t.reportScreensNote}</p>
          </section>

          <div className="study-pair">
            <section className="study-card">
              <h2>{t.reportFormsTitle}</h2>
              <dl className="facts">
                {facts.map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            </section>
            <section className="study-card">
              <h2>{t.reportPeopleTitle}</h2>
              <dl className="facts">
                <div>
                  <dt>{t.reportRoles}</dt>
                  <dd>{t.reportRolesValue(report.nurses, report.students)}</dd>
                </div>
                <div>
                  <dt>{t.reportNews2Used}</dt>
                  <dd>{t.reportOf(report.usedNews2, n)}</dd>
                </div>
                <div>
                  <dt>{t.reportAiUsed}</dt>
                  <dd>{t.reportOf(report.usedAi, n)}</dd>
                </div>
                {report.aiTrust !== null && (
                  <div>
                    <dt>{t.reportAiTrust}</dt>
                    <dd>{num(report.aiTrust)} / 7</dd>
                  </div>
                )}
              </dl>
            </section>
          </div>
        </>
      )}

      {report.blanks.people > 0 && (
        <section className="study-card">
          <h2>{t.blanksTitle}</h2>
          <p className="study-note">{t.blanksNote}</p>
          <dl className="facts">
            <div>
              <dt>{t.blanksPeople}</dt>
              <dd>{t.reportOf(report.blanks.unfinished, report.blanks.people)}</dd>
            </div>
            <div>
              <dt>{t.blanksAnswered}</dt>
              <dd>{t.reportOf(report.blanks.answered, report.blanks.cases)}</dd>
            </div>
            <div>
              <dt>{t.blanksUnanswered}</dt>
              <dd>
                {report.blanks.unanswered}
                {report.blanks.unanswered > 0 && (
                  <small>
                    {Object.entries(report.blanks.byScreen)
                      .filter(([, cases]) => cases > 0)
                      .map(([c, cases]) => `${t.studyScreenName(screenOf(c.toUpperCase() as StudyCondition))}: ${cases}`)
                      .join(' · ')}
                  </small>
                )}
              </dd>
            </div>
          </dl>
        </section>
      )}

      {report.plan?.power && report.plan.power.length > 0 && (
        <section className="study-card">
          <h2>{t.reportPlanTitle(report.plan.participants)}</h2>
          <p className="study-note">{t.reportPlanNote}</p>
          <table className="study-table">
            <thead>
              <tr>
                <th scope="col">{t.reportColPeople}</th>
                <th scope="col">{t.reportColRightCue}</th>
                <th scope="col">{t.reportColWrongCue}</th>
              </tr>
            </thead>
            <tbody>
              {report.plan.power.map((p) => (
                <tr key={p.participants} data-target={p.participants === report.plan?.participants || undefined}>
                  <th scope="row">
                    {p.participants}
                    {p.participants === report.plan?.participants && <span className="target-tag">{t.reportTarget}</span>}
                  </th>
                  <td data-label={t.reportColRightCue}>{t.studyPercent(p.rightCue)}</td>
                  <td data-label={t.reportColWrongCue}>{t.studyPercent(p.wrongCue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <p className="study-note report-caveat">{t.reportCaveat}</p>
      <div className="study-actions no-print">
        <button type="button" className="btn" onClick={() => window.print()}>
          {t.reportPrint}
        </button>
      </div>
    </div>
  );
}
