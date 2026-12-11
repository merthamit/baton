import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { useSeen } from './motion';
import { useT } from '../i18n/LanguageProvider';
import type { StudyCondition } from './studyClient';

export interface Line {
  condition: StudyCondition;
  name: string;
  /** Percent for each place on the x axis; null while there is nothing to show. */
  values: (number | null)[];
}

const height = 250;
const left = 48;
const right = 14;
const top = 12;
const bottom = 30;
const ticks = [0, 25, 50, 75, 100];

/** Percentages over an ordered axis, one line per kind of screen. Arrow keys or the pointer read the values at one place. */
export function LineChart({ label, axis, places, lines }: { label: string; axis: string; places: string[]; lines: Line[] }) {
  const { t } = useT();
  const [chart, seen] = useSeen<HTMLDivElement>();
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(560);
  const [at, setAt] = useState<number | null>(null);

  useEffect(() => {
    if (!box.current || typeof ResizeObserver === 'undefined') {
      return;
    }
    const watch = new ResizeObserver(([entry]) => setWidth(Math.max(240, entry!.contentRect.width)));
    watch.observe(box.current);
    return () => watch.disconnect();
  }, []);

  const last = places.length - 1;
  const inner = width - left - right;
  const x = (i: number) => left + (last === 0 ? inner / 2 : (inner * i) / last);
  const y = (v: number) => top + ((100 - v) / 100) * (height - top - bottom);
  const every = Math.max(1, Math.ceil(places.length / Math.max(2, Math.floor(inner / 56))));

  const point = (e: PointerEvent<SVGSVGElement>) => {
    const place = last === 0 ? 0 : Math.round(((e.clientX - e.currentTarget.getBoundingClientRect().left - left) / inner) * last);
    setAt(Math.min(last, Math.max(0, place)));
  };
  const path = (values: Line['values']) =>
    values.reduce<string>((d, v, i) => (v === null ? d : `${d}${d === '' ? 'M' : 'L'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`), '');
  const shown = at === null || at > last ? null : at;

  return (
    <div ref={chart} className="line-chart" data-seen={seen}>
      <ul className="line-legend">
        {lines.map((l) => {
          const value = l.values[shown ?? last];
          return (
            <li key={l.condition} data-line={l.condition}>
              <span className="line-key" aria-hidden="true" />
              {l.name}
              <strong>{value === null || value === undefined ? '–' : t.studyPercent(Math.round(value))}</strong>
            </li>
          );
        })}
      </ul>
      <p className="line-place" aria-live="polite">
        {axis}: {places[shown ?? last]}
      </p>
      <div ref={box}>
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={label}
          tabIndex={0}
          onPointerMove={point}
          onPointerDown={point}
          onPointerLeave={() => setAt(null)}
          onBlur={() => setAt(null)}
          onKeyDown={(e) => {
            const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
            if (step !== 0) {
              e.preventDefault();
              setAt(Math.min(last, Math.max(0, (shown ?? last) + step)));
            }
          }}
        >
          {ticks.map((v) => (
            <g key={v}>
              <line className="line-grid" x1={left} x2={width - right} y1={y(v)} y2={y(v)} />
              <text className="line-tick" x={left - 8} y={y(v) + 4} textAnchor="end">
                {t.studyPercent(v)}
              </text>
            </g>
          ))}
          {places.map((p, i) =>
            i % every === 0 ? (
              <text key={p} className="line-tick" x={x(i)} y={height - 8} textAnchor={last > 0 && i === last ? 'end' : 'middle'}>
                {p}
              </text>
            ) : null,
          )}
          {shown !== null && <line className="line-cross" x1={x(shown)} x2={x(shown)} y1={top} y2={height - bottom} />}
          {lines.map((l) => (
            <g key={l.condition} data-line={l.condition}>
              <path className="line" d={path(l.values)} pathLength={1} />
              {l.values.map((v, i) =>
                v !== null && (i === shown || (shown === null && i === last)) ? <circle key={i} className="line-dot" cx={x(i)} cy={y(v)} r={5} /> : null,
              )}
            </g>
          ))}
        </svg>
      </div>
    </div>
  );
}
