/** One pocket per case: pressed out once it is answered. A gap marks the break. Decoration: the heading says the numbers. */
export function Blister({ done, total, breakAfter, fresh }: { done: number; total: number; breakAfter: number | null; fresh?: boolean }) {
  return (
    <span className="blister" aria-hidden="true">
      {Array.from({ length: total }, (_, i) => (
        <span key={i} data-out={i < done || undefined} data-fresh={(fresh && i === done - 1) || undefined} data-gap={i === breakAfter || undefined} />
      ))}
    </span>
  );
}

// A letter is a round tablet (pink, mint, white) or an empty pocket (o); "<>" is a capsule over two pockets.
const packs = {
  start: ['oopw', 'm<>p', 'wpmw'],
  agree: ['w<>m', 'pwpw', '<>mp'],
  about: ['pmwp', 'w<>w', 'mpwm'],
  learn: ['<>wp', 'mwpm', 'w<>w'],
  desk: ['oowp', 'm<>w', 'wpmp'],
} as const;

const size = 100;
const torn = 'M-17-9-6-15 3-21 12-13 22-8 18 3 21 14 8 17-3 22-11 14-21 10-15 1Z';

/** A pack of tablets, drawn only with circles and capsules: the picture on a page outside the cases. */
export function Tablets({ name }: { name: keyof typeof packs }) {
  const rows = packs[name];
  return (
    <svg className="tablets" viewBox={`0 0 ${4 * size} ${rows.length * size}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      {rows.flatMap((row, y) =>
        [...row].map((kind, x) => {
          const at = { key: `${x}-${y}`, transform: `translate(${(x + 0.5) * size} ${(y + 0.5) * size})` };
          if (kind === '>') {
            return null; // the other half of the capsule before it
          }
          if (kind === '<') {
            return (
              <g {...at} key={at.key}>
                <rect x={-30} y={-27} width={160} height={54} rx={27} data-tint="b" />
                <path d="M50-27h53a27 27 0 0 1 0 54H50Z" data-tint="w" />
              </g>
            );
          }
          return (
            <g {...at} key={at.key} data-tint={kind}>
              <circle r={37} />
              {kind === 'o' ? <path className="torn" d={torn} /> : <path className="score-line" d="M-25 0h50" />}
            </g>
          );
        }),
      )}
    </svg>
  );
}
