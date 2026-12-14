import type { ReactNode } from 'react';

/** A page of the study outside the cases: the heading on a blue field with its pack of tablets, the content beside it. */
export function Split({ title, note, art, children }: { title: string; note?: string; art?: ReactNode; children: ReactNode }) {
  return (
    <section className="study-split">
      <header className="study-plate">
        <div className="plate-words">
          <h2>{title}</h2>
          {note && <p>{note}</p>}
        </div>
        {art}
      </header>
      <div className="study-body">{children}</div>
    </section>
  );
}
