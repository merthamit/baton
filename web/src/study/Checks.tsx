import { fieldworkTexts } from '../i18n/fieldwork';
import { useT } from '../i18n/LanguageProvider';
import type { CheckPoint } from './studyClient';

const width = 280;
const height = 190;
const pad = { left: 38, right: 12, top: 10, bottom: 26 };
const order: CheckPoint['check'][] = ['qq_people', 'qq_cases', 'qq_residuals', 'spread', 'differences', 'odds_steps'];
const oddsLimits = [0.05, 20] as const;
const oddsTicks = [0.1, 0.25, 0.5, 1, 2, 4, 10];

/** A few round numbers inside a range. */
function ticksOf(low: number, high: number): number[] {
  const rough = (high - low) / 3;
  if (!(rough > 0)) {
    return [low];
  }
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough * 0.999)!;
  const out: number[] = [];
  for (let i = Math.ceil(low / step - 1e-9); i * step <= high + step * 1e-9; i++) {
    out.push(i * step || 0); // never -0
  }
  return out;
}

const decimals = (ticks: number[]) => Math.max(0, ...ticks.map((v) => [0, 1].find((d) => Math.abs(v - Number(v.toFixed(d))) < 1e-9) ?? 2));

interface Scale {
  x: (v: number) => number;
  y: (v: number) => number;
  xTicks: number[];
  yTicks: number[];
}

function scaleOf(check: CheckPoint['check'], points: CheckPoint[]): Scale {
  const odds = check === 'odds_steps';
  const bars = check === 'differences';
  const clip = (v: number) => (odds ? Math.log(Math.min(oddsLimits[1], Math.max(oddsLimits[0], v))) : v);
  const xs = points.flatMap((p) => (bars ? [p.low!, p.high!] : [p.x]));
  const ys = points.flatMap((p) => (odds ? [p.low ?? p.y, p.high ?? p.y, 1] : [p.y])).map(clip);
  let [x0, x1] = [Math.min(...xs), Math.max(...xs)];
  let [y0, y1] = [Math.min(...ys), Math.max(...ys)];
  if (check.startsWith('qq')) {
    // One scale both ways, so the line of a normal distribution is the diagonal.
    x0 = y0 = Math.min(x0, y0);
    x1 = y1 = Math.max(x1, y1);
  } else if (bars) {
    y0 = 0;
    x1 = Math.max(Math.abs(x0), Math.abs(x1));
    x0 = -x1; // zero in the middle: leaning to one side shows at once
  } else if (odds) {
    [x0, x1] = [x0 - 0.5, x1 + 0.5];
  } else {
    y1 = Math.max(Math.abs(y0), Math.abs(y1));
    y0 = -y1;
  }
  return {
    x: (v) => pad.left + ((v - x0) / (x1 - x0 || 1)) * (width - pad.left - pad.right),
    y: (v) => height - pad.bottom - ((clip(v) - y0) / (y1 - y0 || 1)) * (height - pad.top - pad.bottom),
    xTicks: odds ? [...new Set(points.map((p) => p.x))] : ticksOf(x0, x1),
    yTicks: odds ? oddsTicks.filter((v) => Math.log(v) >= y0 && Math.log(v) <= y1) : ticksOf(y0, y1),
  };
}

type Num = (n: number, digits?: number) => string;

function Chart({ check, points, label, num }: { check: CheckPoint['check']; points: CheckPoint[]; label: string; num: Num }) {
  const s = scaleOf(check, points);
  const odds = check === 'odds_steps';
  const floor = height - pad.bottom;
  const end = width - pad.right;
  return (
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} className="check-chart">
      {s.yTicks.map((v) => (
        <g key={v}>
          <line className="line-grid" x1={pad.left} x2={end} y1={s.y(v)} y2={s.y(v)} />
          <text className="line-tick" x={pad.left - 6} y={s.y(v) + 4} textAnchor="end">
            {num(v, odds ? decimals([v]) : decimals(s.yTicks))}
          </text>
        </g>
      ))}
      {s.xTicks.map((v) => (
        <text key={v} className="line-tick" x={s.x(v)} y={height - 8} textAnchor="middle">
          {num(v, decimals(s.xTicks))}
        </text>
      ))}
      {check.startsWith('qq') && <line className="check-line" x1={pad.left} y1={floor} x2={end} y2={pad.top} />}
      {check === 'spread' && <line className="check-line" x1={pad.left} x2={end} y1={s.y(0)} y2={s.y(0)} />}
      {odds && <line className="check-line" x1={pad.left} x2={end} y1={s.y(1)} y2={s.y(1)} />}
      {points.map((p, i) =>
        check === 'differences' ? (
          <rect key={i} className="check-bar" x={s.x(p.low!) + 1} width={Math.max(1, s.x(p.high!) - s.x(p.low!) - 2)} y={s.y(p.y)} height={Math.max(0, floor - s.y(p.y))} />
        ) : (
          <g key={i}>
            {odds && p.low !== null && p.high !== null && <line className="check-range" x1={s.x(p.x)} x2={s.x(p.x)} y1={s.y(p.low)} y2={s.y(p.high)} />}
            <circle className="check-dot" cx={s.x(p.x)} cy={s.y(p.y)} r={odds ? 5 : 2.6} />
          </g>
        ),
      )}
      {check === 'differences' && <line className="check-line" x1={s.x(0)} x2={s.x(0)} y1={pad.top} y2={floor} />}
    </svg>
  );
}

/** The charts by which a person judges the tests' assumptions: small multiples, one row per kind of check. */
export function Checks({ points, num }: { points: CheckPoint[]; num: Num }) {
  const { lang } = useT();
  const text = fieldworkTexts[lang];
  if (points.length === 0) {
    return null;
  }
  return (
    <section className="plan-group checks">
      <h3>{text.checksTitle}</h3>
      <p className="study-note">{text.checksNote}</p>
      {order.map((check) => {
        const own = points.filter((p) => p.check === check);
        const panels = [...new Set(own.map((p) => p.panel))];
        return panels.length === 0 ? null : (
          <div key={check} className="check-row">
            <h4>{text.checkNames[check]}</h4>
            <p className="study-note small">{text.checkReads[check]}</p>
            <div className="check-grid">
              {panels.map((panel) => (
                <figure key={panel}>
                  <figcaption>{text.panels[panel] ?? panel}</figcaption>
                  <Chart check={check} points={own.filter((p) => p.panel === panel)} label={`${text.checkNames[check]}: ${text.panels[panel] ?? panel}`} num={num} />
                </figure>
              ))}
            </div>
          </div>
        );
      })}
    </section>
  );
}
