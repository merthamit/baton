import type { CSSProperties, ReactNode } from 'react';

/** One square per case, filled as they are answered; a gap marks the break. Decoration: the heading says the numbers. */
export function CaseSquares({ done, total, breakAfter }: { done: number; total: number; breakAfter: number | null }) {
  return (
    <span className="case-squares" aria-hidden="true">
      {Array.from({ length: total }, (_, i) => (
        <span key={i} style={{ '--i': i } as CSSProperties} data-on={i < done || undefined} data-gap={i === breakAfter || undefined} />
      ))}
    </span>
  );
}

/** A page of the study outside the cases: the heading on a dark plate, the content beside it, joined by one line. */
export function Split({ title, note, art, children }: { title: string; note?: string; art?: ReactNode; children: ReactNode }) {
  return (
    <section className="study-split">
      <header className="study-plate">
        <h2>{title}</h2>
        {note && <p>{note}</p>}
        {art}
      </header>
      <div className="study-body">{children}</div>
    </section>
  );
}
