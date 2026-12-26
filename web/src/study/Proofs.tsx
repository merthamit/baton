import type { ReactNode } from 'react';
import type { ScorePoint } from '../api/types';
import { aboutTexts, type ProofPart } from '../i18n/about';
import { useT } from '../i18n/LanguageProvider';
import { riskText, shapeOf, tierOf } from '../risk';
import { Shape } from '../ui/Icon';
import { Ranking } from './Closing';
import { Cue } from './Cue';
import { Choices, Slider } from './fields';
import { LineChart } from './LineChart';
import { MeasureTable } from './MeasureTable';
import { decisions, roles, type CaseView } from './studyClient';

/** Made up, and in no case file: a researcher who shows this page gives no case away. The points are those of the NEWS2 table. */
const points = [
  { at: '2026-01-01T18:00:00+03:00', total: 0, risk: 'Low' as const, values: [18, 97, 124, 82, 37.2], subs: [0, 0, 0, 0, 0] },
  { at: '2026-01-01T22:00:00+03:00', total: 6, risk: 'Medium' as const, values: [22, 95, 108, 96, 38.2], subs: [2, 1, 1, 1, 1] },
].map(({ at, total, risk, values: [rr, spO2, bp, pulse, temperature], subs: [a, b, c, d, e] }): ScorePoint => ({
  at,
  total,
  risk,
  minimumTotal: total,
  response: null,
  minimumMonitoringFrequency: null,
  parametersScoring3: [],
  problems: [],
  notes: [],
  sources: [],
  subScores: { respirationRate: a!, spO2: b!, supplementalOxygen: 0, systolicBp: c!, pulseRate: d!, temperature: e!, consciousness: 0 },
  input: { respirationRate: rr!, spO2: spO2!, spO2Scale: 'Scale1', onSupplementalOxygen: false, systolicBp: bp!, pulseRate: pulse!, temperatureCelsius: temperature!, consciousness: 'Alert' },
}));

const nothing = () => undefined;

/**
 * Every part a nurse sees, as a picture with its source beside it. The pictures are the real parts of the screens, so they
 * cannot fall behind them; they are inert, and a screen reader gets the words beside them only.
 */
export function Proofs() {
  const { t, lang } = useT();
  const text = aboutTexts[lang];
  const { example } = text;
  const latest = points[1]!;
  const view: CaseView = { id: '', patient: { age: 64, sex: 'F', story: '', details: [] }, points, concern: null, aiAlert: null };
  const pictures: Record<ProofPart, ReactNode> = {
    patient: (
      <>
        <p className="study-patient">{t.studyPatientLine(64, 'F')}</p>
        <p>{example.story}</p>
      </>
    ),
    score: (
      <>
        <div className="study-latest" data-tier={tierOf(latest) ?? 'none'} data-risk={latest.risk ?? undefined}>
          <span className="study-latest-label muted">{t.studyLatest}</span>
          <span className="score">
            <Shape shape={shapeOf(tierOf(latest))} />
            <span className="score-n mono">{latest.total}</span>
          </span>
          <span className="risk">{riskText(latest, t)}</span>
        </div>
        <MeasureTable points={points} />
      </>
    ),
    concern: <Cue view={{ ...view, concern: { level: 2, reason: example.concern, time: '21:40', by: example.by } }} />,
    ai: <Cue view={{ ...view, aiAlert: { level: 'Medium', message: example.ai } }} />,
    decision: (
      <div className="choice-group decision">
        <p className="proof-question">{t.studyDecisionQ}</p>
        <div className="choices choices-3">
          {decisions.map((d) => (
            <span key={d} className="choice">
              <span>{t.studyDecisionName(d)}</span>
            </span>
          ))}
        </div>
      </div>
    ),
    worry: (
      <Choices question={t.studyWorryQ} columns={11} value={null} onChange={nothing} options={[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((value) => ({ value, label: value }))} ends={t.studyWorryEnds} />
    ),
    confidence: (
      <Choices question={t.studyConfidenceQ} columns={5} value={null} onChange={nothing} options={[1, 2, 3, 4, 5].map((value) => ({ value, label: value }))} ends={[t.studyConfidenceName(1), t.studyConfidenceName(5)]} />
    ),
    profile: (
      <>
        <Choices question={t.studyRoleQ} columns={2} value={null} onChange={nothing} options={roles.map((value) => ({ value, label: t.studyRoleName(value) }))} />
        <Choices question={t.studyAiTrustQ} columns={7} value={null} onChange={nothing} options={[1, 2, 3, 4, 5, 6, 7].map((value) => ({ value, label: value }))} ends={t.studyAiTrustEnds} />
      </>
    ),
    sus: <Choices question={`1. ${example.sus}`} columns={5} value={null} onChange={nothing} options={[1, 2, 3, 4, 5].map((value) => ({ value, label: value }))} ends={[t.studySusScale(1), t.studySusScale(5)]} />,
    tlx: <Slider label={example.tlx.label} low={example.tlx.low} high={example.tlx.high} value={undefined} onChange={nothing} />,
    rank: <Ranking question={t.studyRankUseful} screens={['News2', 'Concern', 'Ai']} value={[]} onChange={nothing} />,
    analysis: (
      <LineChart
        label={example.chart}
        axis={example.chartAxis}
        places={['1', '2', '3', '4']}
        lines={[
          { condition: 'A', name: t.studyScreenName('News2'), values: [58, 61, 63, 62] },
          { condition: 'B', name: t.studyScreenName('Concern'), values: [60, 66, 70, 74] },
          { condition: 'C', name: t.studyScreenName('Ai'), values: [55, 57, 66, 68] },
        ]}
      />
    ),
  };
  return (
    <ol className="proofs">
      {text.proofs.map((p) => (
        <li key={p.part} className="proof" data-part={p.part}>
          <div className="proof-picture" inert aria-hidden="true">
            {pictures[p.part]}
          </div>
          <div className="proof-words">
            <h3>{p.title}</h3>
            <p className="proof-kind" data-kind={p.kind}>
              {text.proofKinds[p.kind]}
            </p>
            <p>{p.text}</p>
            {p.cite?.map((c) => (
              <p key={c} className="proof-cite">
                {c}
              </p>
            ))}
          </div>
        </li>
      ))}
    </ol>
  );
}
