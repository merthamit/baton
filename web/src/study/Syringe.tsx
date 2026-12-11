import { useId, useState, type CSSProperties, type ReactNode } from 'react';

// Upright, centred on x = 0, needle down; the whole drawing is then tilted. Each part is stacked from dashed copies, which
// gives it a side face without any shading.
const body =
  'M-44 40H44Q48 40 48 44V48Q48 52 44 52H30V230L9 244V268H2V372L-2 380V268H-9V244L-30 230V52H-44Q-48 52 -48 48V44Q-48 40 -44 40Z';
const plunger = 'M-26 -62H26Q31 -62 31 -57V-53Q31 -48 26 -48H8V112H-8V-48H-26Q-31 -48 -31 -53V-57Q-31 -62 -26 -62Z';
const depth = [9, 8, 7, 6, 5, 4, 3, 2, 1];
const dashes = ['14 3 5 3', '26 4 3 4', '8 3 18 4', '40 3 6 3'];

function Solid({ d, children }: { d: string; children?: ReactNode }) {
  return (
    <>
      {depth.map((k) => (
        <path key={k} d={d} className="syringe-side" transform={`translate(${-2.4 * k} ${1.3 * k})`} />
      ))}
      <path d={d} className="syringe-front" />
      {children}
    </>
  );
}

const steps = (from: number, to: number, step: number) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);

// How far the plunger is moved for a share already given: 0 is a full barrel, 1 an empty one.
const travel = (given: number) => `${(-52 + 148 * given).toFixed(1)}px`;

/**
 * A syringe drawn in dashed lines for the dark plates: full at the start of the session, half empty at the break, empty at
 * the end. The plunger goes once from one level to the other, again when the pointer comes over it. Decoration.
 */
export function Syringe({ from, to }: { from: number; to: number }) {
  const id = useId();
  const [run, setRun] = useState(0);
  return (
    <svg
      className="syringe"
      viewBox="-226 -122 342 482"
      aria-hidden="true"
      focusable="false"
      style={{ '--from': travel(from), '--to': travel(to) } as CSSProperties}
      onPointerEnter={() => setRun(run + 1)}
    >
      <clipPath id={id}>
        <path d="M-29 53H29V229L9 243V268H-9V243L-29 229Z" />
      </clipPath>
      <g className="syringe-squares">
        <rect x={-150} y={-40} width={22} height={22} data-level={1} />
        <rect x={-196} y={70} width={22} height={22} data-level={2} />
        <rect x={60} y={150} width={22} height={22} data-level={2} />
        <rect x={84} y={176} width={22} height={22} data-level={1} />
        <rect x={-40} y={296} width={22} height={22} data-level={1} />
      </g>
      <g key={run} transform="rotate(32)">
        <g className="syringe-plunger">
          <Solid d={plunger} />
        </g>
        <Solid d={body}>
          <g clipPath={`url(#${id})`}>
            {steps(62, 262, 5).map((y, i) => (
              <line key={y} className="syringe-fluid" x1={-30} x2={30} y1={y} y2={y} strokeDasharray={dashes[i % dashes.length]} />
            ))}
            <g className="syringe-plunger">
              {/* Covers the fluid above the stopper. */}
              <rect x={-30} y={-60} width={60} height={172} className="syringe-empty" />
              <path d="M-8 -60V112M8 -60V112" className="syringe-line" />
              <path d="M-30 112H30V130H-30Z" className="syringe-stopper" />
              <path d="M-30 118H30M-30 124H30" className="syringe-line" />
            </g>
          </g>
          {steps(70, 220, 15).map((y, i) => (
            <line key={y} className="syringe-mark" x1={i % 2 ? 20 : 13} x2={30} y1={y} y2={y} />
          ))}
          <path d={body} className="syringe-outline" />
        </Solid>
      </g>
      {/* Outside the tilt, so it falls straight down. */}
      <path key={`drop-${run}`} className="syringe-drop" data-falls={to > from || undefined} d="M-203 324Q-197 333 -197 337A6 6 0 0 1 -209 337Q-209 333 -203 324Z" />
    </svg>
  );
}
