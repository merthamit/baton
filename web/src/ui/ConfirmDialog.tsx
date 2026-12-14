import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { EscalationTier } from '../api/types';
import { useT } from '../i18n/LanguageProvider';

export interface DialogResult {
  text: string;
  tier: EscalationTier | undefined;
  /** A concern's grade (0–3) when the dialog asks for one. */
  level?: number;
}

interface ConfirmDialogProps {
  /** Names the action, the bed and the patient: identity is confirmed before every action. */
  title: string;
  withNote?: boolean;
  withTier?: boolean;
  defaultTier?: EscalationTier;
  /** A concern: ask for its grade (1 mild, 2 clear, 3 serious), one tap, required. */
  withLevel?: boolean;
  /** Also offer 0 "not worried now", which closes the open concern. */
  canClear?: boolean;
  /** What confirming means, shown by the button's colour: confirm (green), escalate (orange, a call), danger (red,
   *  ends something). A dialog with a tier is a call, so it escalates unless told otherwise. */
  tone?: 'confirm' | 'escalate' | 'danger';
  /** The careful answer is the main button: cancelling is coloured and has the focus. */
  cancelFirst?: boolean;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Fields or words of the caller's own, under the title. */
  children?: ReactNode;
  onConfirm: (result: DialogResult) => void;
  onCancel: () => void;
}

const tiers: EscalationTier[] = ['OnCallDoctor', 'SeniorDoctor', 'CriticalCare'];

/** A small confirmation dialog: the patient's name in the title, an optional note and tier, Confirm or Cancel (Esc). */
export function ConfirmDialog({ title, withNote, withTier, defaultTier = 'OnCallDoctor', withLevel, canClear, tone, cancelFirst, confirmLabel, cancelLabel, children, onConfirm, onCancel }: ConfirmDialogProps) {
  const { t } = useT();
  const titleId = useId();
  const noteId = useId();
  const [text, setText] = useState('');
  const [tier, setTier] = useState<EscalationTier>(defaultTier);
  const [level, setLevel] = useState<number | null>(null);
  const first = useRef<HTMLTextAreaElement & HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef(onCancel);
  cancel.current = onCancel;

  // Once per opening: focus the first field, close on Escape, and give focus back to whatever opened the dialog.
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // showModal() traps focus and makes the page behind inert; without it (older browsers, tests) it stays open.
    const element = dialog.current;
    if (element && typeof element.showModal === 'function' && !element.open) {
      try {
        element.showModal();
      } catch {
        element.setAttribute('open', '');
      }
    } else {
      element?.setAttribute('open', '');
    }
    const onNativeCancel = (e: Event) => {
      e.preventDefault(); // Esc: let React close it, so focus returns to the opener
      cancel.current();
    };
    element?.addEventListener('cancel', onNativeCancel);
    first.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        cancel.current();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      element?.removeEventListener('cancel', onNativeCancel);
      // Close the modal before it leaves the page, then give focus back to whatever opened it.
      if (element?.open && typeof element.close === 'function') {
        element.close();
      }
      opener?.focus();
    };
  }, []);

  return (
    <div className="dialog-backdrop">
      <dialog ref={dialog} aria-modal="true" aria-labelledby={titleId} className="confirm">
        <form
          method="dialog"
          onSubmit={(e) => {
            e.preventDefault();
            if (withLevel && level === null) {
              return;
            }
            onConfirm(withLevel ? { text: text.trim(), tier: withTier ? tier : undefined, level: level! } : { text: text.trim(), tier: withTier ? tier : undefined });
          }}
        >
          <h2 id={titleId}>{title}</h2>
          {children}
          {withTier && (
            <fieldset>
              <legend>{t.tierLabel}</legend>
              {tiers.map((value) => (
                <label key={value}>
                  <input type="radio" name="tier" value={value} checked={tier === value} onChange={() => setTier(value)} />
                  {t[`tier${value}`]}
                </label>
              ))}
            </fieldset>
          )}
          {withLevel && (
            <fieldset className="concern-levels">
              <legend>{t.concernLevelLabel}</legend>
              {(canClear ? [1, 2, 3, 0] : [1, 2, 3]).map((value) => (
                <label key={value} data-level={value}>
                  <input type="radio" name="concern-level" value={value} checked={level === value} onChange={() => setLevel(value)} />
                  <span className="concern-dots" aria-hidden="true">
                    {[1, 2, 3].map((n) => (
                      <span key={n} data-on={n <= value || undefined} />
                    ))}
                  </span>
                  <span>
                    <b>{t.concernLevelName(value)}</b> <span className="muted">{t.concernLevelHint(value)}</span>
                  </span>
                </label>
              ))}
            </fieldset>
          )}
          {withNote && (
            <label htmlFor={noteId} className="note-field">
              {t.noteLabel}
              <textarea id={noteId} ref={first} rows={3} value={text} onChange={(e) => setText(e.target.value)} />
            </label>
          )}
          <div className="dialog-actions">
            <button type="button" className={cancelFirst ? 'btn primary' : 'btn'} ref={cancelFirst ? first : undefined} onClick={onCancel}>
              {cancelLabel ?? t.cancel}
            </button>
            <button type="submit" className={cancelFirst ? 'btn' : `btn ${tone ?? (withTier ? 'escalate' : 'confirm')}`} ref={withNote || cancelFirst ? undefined : first} disabled={withLevel && level === null}>
              {confirmLabel ?? t.confirm}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
