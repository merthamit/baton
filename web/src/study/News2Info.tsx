import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useT } from '../i18n/LanguageProvider';

/** What NEWS2 is, in the words used everywhere: before the cases, in practice and on all three screens. */
export function News2Text({ id, level = 'p' }: { id?: string; level?: 'p' | 'h3' }) {
  const { t } = useT();
  const Title = level;
  return (
    <>
      <Title className="news2-what" id={id}>
        {t.studyNews2What}
      </Title>
      {t.studyNews2Lines.map((line) => (
        <p key={line}>{line}</p>
      ))}
      <p className="news2-source">{t.studyNews2Source}</p>
    </>
  );
}

/** The score as a button that says what NEWS2 is. Escape, a press outside or a second press closes it. */
export function News2Info({ children, onToggle }: { children: ReactNode; onToggle?: (open: boolean) => void }) {
  const { t } = useT();
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);

  const change = (next: boolean) => {
    setOpen(next);
    onToggle?.(next);
  };

  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        change(false);
        button.current?.focus();
      }
    };
    // On the whole click, not at its start: closing moves the page, and the press would land on another choice.
    const onPress = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) {
        change(false);
      }
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('click', onPress);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('click', onPress);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- change only sets state and refs
  }, [open]);

  return (
    <div className="news2-info" ref={box}>
      <button ref={button} type="button" className="news2-open" aria-expanded={open} aria-controls={open ? id : undefined} title={t.studyNews2What} onClick={() => change(!open)}>
        {children}
        <span className="info-mark" aria-hidden="true">
          i
        </span>
        <span className="visually-hidden">{t.studyNews2What}</span>
      </button>
      <div className="news2-note" id={id} role="status" hidden={!open}>
        {open && (
          <>
            <News2Text />
            <button type="button" className="btn" onClick={() => change(false)}>
              {t.studyNews2Close}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
