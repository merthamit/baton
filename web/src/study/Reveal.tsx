import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import { motionAllowed } from './motion';

export type RevealState = 'waiting' | 'large' | 'placed';

interface RevealProps {
  state: RevealState;
  label: string;
  className?: string;
  /** Behind the large card's text: the lights of a cue. */
  backdrop?: ReactNode;
  children: ReactNode;
}

/**
 * One part of a case. It keeps its place, unseen, while it waits; stands large in front of the case in its turn; and
 * then moves to its place. The same for every part, so the parts differ only in what they say.
 */
export function Reveal({ state, label, className = '', backdrop, children }: RevealProps) {
  const place = useRef<HTMLElement>(null);
  const from = useRef<DOMRect | null>(null);

  // From where it stood large to its place. Nothing waits for the movement.
  useLayoutEffect(() => {
    const element = place.current;
    const start = from.current;
    if (state !== 'placed' || !element || !start) {
      return;
    }
    element.focus({ preventScroll: true });
    if (!motionAllowed() || typeof element.animate !== 'function') {
      return;
    }
    const end = element.getBoundingClientRect();
    if (end.bottom < 0 || end.top > window.innerHeight) {
      return; // on a phone its place can be further down: nothing to see moving
    }
    element.animate(
      [
        { transform: `translate(${start.left - end.left}px, ${start.top - end.top}px) scale(${start.width / end.width})` },
        { transform: 'none' },
      ],
      { duration: 550, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    );
  }, [state]);

  return (
    <>
      <section ref={place} tabIndex={-1} className={`reveal-place ${className}`} aria-label={label} style={state === 'placed' ? undefined : { visibility: 'hidden' }}>
        {backdrop}
        {children}
      </section>
      {state === 'large' && (
        <Large label={label} className={className} backdrop={backdrop} box={from}>
          {children}
        </Large>
      )}
    </>
  );
}

function Large({ label, className, backdrop, children, box }: Pick<RevealProps, 'label' | 'className' | 'backdrop' | 'children'> & { box: RefObject<DOMRect | null> }) {
  const dialog = useRef<HTMLDialogElement>(null);

  // showModal() makes the case behind it inert, so nothing is answered before every part was seen; without it (older
  // browsers, tests) the dialog is simply open.
  useLayoutEffect(() => {
    const element = dialog.current!;
    if (typeof element.showModal === 'function') {
      element.showModal();
    } else {
      element.setAttribute('open', '');
    }
    const stay = (e: Event) => e.preventDefault(); // Esc does not skip a part
    element.addEventListener('cancel', stay);
    return () => {
      box.current = element.getBoundingClientRect();
      element.removeEventListener('cancel', stay);
    };
  }, [box]);

  return (
    <dialog ref={dialog} className={`reveal-large ${className}`} aria-label={label}>
      {backdrop}
      <div className="reveal-body" inert>
        {children}
      </div>
    </dialog>
  );
}
