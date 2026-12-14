import { useId, type CSSProperties } from 'react';

/** The session is one night shift: it opens in the evening, rests over a glass of tea at midnight and ends at dawn. */
export type SceneName = 'evening' | 'tea' | 'dawn' | 'desk';

const stars = [
  [34, 40, 2.4], [72, 22, 1.6], [112, 46, 1.8], [150, 20, 2.6], [196, 38, 1.6], [284, 92, 2], [22, 88, 1.6], [296, 28, 1.8], [128, 78, 1.4], [178, 66, 1.5],
] as const;
const confetti = [
  [60, 46, 12], [92, 26, -20], [126, 52, 40], [170, 30, 15], [204, 56, -35], [238, 34, 25], [44, 84, -15], [270, 70, 50], [150, 72, -8], [108, 88, 30],
] as const;
const windows = [
  [0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1], [0, 2], [2, 2],
] as const;

function Hospital({ lit }: { lit: readonly number[] }) {
  return (
    <g transform="translate(26 96)">
      <rect className="scene-wall" width="104" height="112" rx="10" />
      <rect className="scene-roof" x="30" y="-20" width="44" height="32" rx="8" />
      <path className="scene-cross" d="M49 -13h6v6h6v6h-6v6h-6v-6h-6v-6h6z" />
      {windows.map(([x, y], i) => (
        <rect key={i} className="scene-window" data-lit={lit.includes(i) || undefined} x={14 + x * 28} y={22 + y * 28} width="20" height="18" rx="4" />
      ))}
      <path className="scene-door" d="M42 112V90a10 10 0 0 1 20 0v22z" />
    </g>
  );
}

/** The helper: a relay baton in a nurse's cap. It only appears outside the cases, so it never seems to judge an answer. */
function Helper({ mood }: { mood: 'hello' | 'rest' | 'glad' }) {
  const arms = {
    hello: ['M-31 8Q-48 18 -42 34', 'M31 4Q50 -6 48 -28'],
    rest: ['M-31 12Q-44 26 -24 32', 'M31 12Q42 26 34 34'],
    glad: ['M-31 2Q-50 -8 -46 -30', 'M31 2Q50 -8 46 -30'],
  }[mood];
  return (
    <g className="helper">
      <path className="helper-limb" d="M-12 50V66M12 50V66" />
      <path className="helper-limb" d={arms[0]} />
      <path className={mood === 'hello' ? 'helper-limb helper-wave' : 'helper-limb'} d={arms[1]} />
      <rect className="helper-body" x="-33" y="-48" width="66" height="102" rx="33" />
      <path className="helper-band" d="M-33 24H33" />
      <path className="helper-shine" d="M-21 -20Q-21 -36 -8 -39" />
      <path className="helper-cap" d="M-25 -40Q-22 -62 0 -62T25 -40Q0 -50 -25 -40Z" />
      <path className="scene-cross" d="M-2.5 -59h5v4h4v5h-4v4h-5v-4h-4v-5h4z" />
      <g className="helper-eyes">
        {mood === 'rest' ? (
          <path className="helper-face" d="M-17 -10Q-12 -5 -7 -10M7 -10Q12 -5 17 -10" />
        ) : (
          <>
            <circle cx="-12" cy="-10" r="4.4" />
            <circle cx="12" cy="-10" r="4.4" />
          </>
        )}
      </g>
      <circle className="helper-cheek" cx="-21" cy="1" r="5" />
      <circle className="helper-cheek" cx="21" cy="1" r="5" />
      <path className="helper-face" d={mood === 'glad' ? 'M-8 1Q0 12 8 1Z' : 'M-7 2Q0 8 7 2'} />
    </g>
  );
}

/** A tulip-shaped glass of tea on its saucer. */
function Tea() {
  return (
    <g transform="translate(150 158)">
      <path className="tea-steam" d="M-5 -24q-6 -8 0 -15t0 -15" />
      <path className="tea-steam" d="M7 -24q-6 -8 0 -15t0 -15" />
      <path className="tea-glass" d="M-13 -18H15Q9 -2 14 10Q17 24 1 24T-12 10Q-7 -2 -13 -18Z" />
      <path className="tea" d="M-10 -9H12Q9 0 12 10Q14 21 1 21T-10 10Q-7 0 -10 -9Z" />
      <ellipse className="tea-saucer" cx="1" cy="28" rx="24" ry="5" />
    </g>
  );
}

/** A small drawn picture for the pages around the cases. Decoration: the words beside it say everything. */
export function Scene({ name }: { name: SceneName }) {
  const id = useId();
  const day = name === 'dawn';
  return (
    <svg className="scene" data-scene={name} viewBox="0 0 320 236" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`${id}sky`} x1="0" y1="0" x2="0" y2="1">
          <stop className="sky-top" offset="0" />
          <stop className="sky-low" offset="1" />
        </linearGradient>
        <clipPath id={`${id}frame`}>
          <rect width="320" height="236" rx="22" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${id}frame)`}>
        <rect width="320" height="236" fill={`url(#${id}sky)`} />
        {!day &&
          stars.map(([x, y, r], i) => <circle key={i} className="star" style={{ '--i': i } as CSSProperties} cx={x} cy={y} r={r} />)}
        {day ? (
          <g className="sun">
            <circle className="sun-glow" cx="232" cy="120" r="62" />
            <circle className="sun-disc" cx="232" cy="120" r="38" />
          </g>
        ) : (
          <path className="moon" d="M262 34a27 27 0 1 0 22 42a22 22 0 0 1 -22 -42z" />
        )}
        <ellipse className="cloud" cx="176" cy="96" rx="30" ry="9" />
        <ellipse className="cloud" cx="190" cy="90" rx="18" ry="9" />
        <ellipse className="hill-far" cx="270" cy="236" rx="170" ry="62" />
        <Hospital lit={name === 'evening' ? [0, 2, 3, 4, 7] : day ? [1, 6] : [2, 4, 6]} />
        <ellipse className="hill-near" cx="120" cy="250" rx="240" ry="50" />
        {name === 'tea' && <Tea />}
        <g transform={name === 'tea' ? 'translate(222 150)' : 'translate(226 146)'}>
          <Helper mood={name === 'tea' ? 'rest' : day ? 'glad' : 'hello'} />
        </g>
        {day &&
          confetti.map(([x, y, turn], i) => (
            <rect key={i} className="confetti" data-tint={i % 3} style={{ '--i': i } as CSSProperties} x={x} y={y} width="8" height="5" rx="1.5" transform={`rotate(${turn} ${x} ${y})`} />
          ))}
      </g>
    </svg>
  );
}
