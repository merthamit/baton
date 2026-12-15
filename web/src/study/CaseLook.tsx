import { useEffect, useId, useRef, useState } from 'react';
import { fieldworkTexts } from '../i18n/fieldwork';
import { useT } from '../i18n/LanguageProvider';
import { floorTierOf, riskText, shapeOf, tierOf } from '../risk';
import { Shape } from '../ui/Icon';
import { Cue } from './Cue';
import { MeasureTable } from './MeasureTable';
import { fetchCase, type CaseLook as Look } from './studyClient';

/**
 * One case as the research team reads it, over the page: the patient and every set of measures as the nurse sees them, then
 * the two cues the case can carry (the concern in condition B, the AI alert in C) and the answer of the case file.
 */
export function CaseLook({ id, onClose }: { id: string; onClose: () => void }) {
  const { t, lang } = useT();
  const text = fieldworkTexts[lang];
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const [look, setLook] = useState<Look | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let gone = false;
    setLook(null);
    setFailed(false);
    fetchCase(id, lang).then(
      (found) => !gone && setLook(found),
      () => !gone && setFailed(true),
    );
    return () => {
      gone = true;
    };
  }, [id, lang]);

  // Opened like every dialog here: modal where the browser can, closed with Escape, focus back to the case it came from.
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const element = dialog.current;
    try {
      if (element && typeof element.showModal === 'function' && !element.open) {
        element.showModal();
      } else {
        element?.setAttribute('open', '');
      }
    } catch {
      element?.setAttribute('open', '');
    }
    const onCancel = (e: Event) => {
      e.preventDefault();
      close.current();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close.current();
    element?.addEventListener('cancel', onCancel);
    document.addEventListener('keydown', onKey);
    element?.querySelector<HTMLButtonElement>('.case-look-close')?.focus();
    return () => {
      element?.removeEventListener('cancel', onCancel);
      document.removeEventListener('keydown', onKey);
      if (element?.open && typeof element.close === 'function') {
        element.close();
      }
      opener?.focus();
    };
  }, []);

  const view = look?.case;
  const latest = view?.points.at(-1) ?? null;
  const tier = tierOf(latest) ?? floorTierOf(latest);

  return (
    <div className="dialog-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <dialog ref={dialog} aria-modal="true" aria-labelledby={titleId} className="confirm case-look" onClick={(e) => e.target === e.currentTarget && onClose()}>
        <header className="case-look-head">
          <h2 id={titleId}>
            <span className="mono">{id}</span>
            {look?.spare && <span className="tag">{text.caseLookSpare}</span>}
          </h2>
          <button type="button" className="btn case-look-close" onClick={onClose}>
            {text.caseLookClose}
          </button>
        </header>
        {failed && (
          <p className="study-error" role="alert">
            {text.failed}
          </p>
        )}
        {!view && !failed && <p className="muted">{text.caseLookLoading}</p>}
        {view && look && (
          <div className="case-look-body">
            <section>
              <h3>{t.studyPatientTitle}</h3>
              <p className="study-patient">{t.studyPatientLine(view.patient.age, view.patient.sex)}</p>
              <p className="study-story">{view.patient.story}</p>
              {view.patient.details.length > 0 && (
                <dl className="study-details">
                  {view.patient.details.map((d) => (
                    <div key={d.label}>
                      <dt>{d.label}</dt>
                      <dd>{d.text}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </section>
            {latest && (
              <section>
                <div className="study-latest" data-tier={tier ?? 'none'} data-risk={latest.risk ?? undefined}>
                  <span className="study-latest-label muted">{t.studyLatest}</span>
                  <span className="score">
                    <Shape shape={shapeOf(tier)} />
                    <span className="score-n mono">{latest.total ?? '—'}</span>
                  </span>
                  <span className="risk">{riskText(latest, t)}</span>
                </div>
                <MeasureTable points={view.points} />
              </section>
            )}
            <div className="case-look-cues">
              {look.concern && (
                <section className="cue">
                  <p className="case-look-where muted small">{text.caseLookShownIn('B')}</p>
                  <Cue view={{ ...view, concern: look.concern, aiAlert: null }} />
                </section>
              )}
              {look.aiAlert && (
                <section className="cue">
                  <p className="case-look-where muted small">{text.caseLookShownIn('C')}</p>
                  <Cue view={{ ...view, concern: null, aiAlert: look.aiAlert }} />
                </section>
              )}
            </div>
            <p className="case-look-answer">
              {text.caseLookAnswer}: <strong>{t.studyDecisionName(look.answer)}</strong>
            </p>
          </div>
        )}
      </dialog>
    </div>
  );
}
