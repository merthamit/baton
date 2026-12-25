import { useEffect } from 'react';
import { tellAttention, type StudyPlace, type StudyRested } from './studyClient';

const sendMs = 15_000;
const awayMs = 120_000; // nothing moved for this long: nobody is reading any more
const parkedMs = 30_000; // a pointer that lies still this long is only parked
const longest = 80;

/**
 * What the pointer is on: the words of a button or link, else the heading of its card. In a row of a list or a table only the
 * heading counts, because a row can name a person or a code.
 */
export function thingAt(target: EventTarget | null): string | null {
  if (!(target instanceof Element)) {
    return null;
  }
  const control = target.closest('button, a, summary');
  const named = control && !control.closest('li, tbody') ? control : target.closest('section, details')?.querySelector('h2, summary');
  const words = (named?.getAttribute('aria-label') ?? named?.textContent ?? '').replace(/\s+/g, ' ').replace(/\s*\(\d+\)$/, '').trim();
  return words === '' ? null : words.slice(0, longest);
}

/** Tells the server how long this part of the screen was looked at and what the pointer rested on, a second at a time. */
export function useAttention(place: StudyPlace | null) {
  useEffect(() => {
    if (!place) {
      return;
    }
    let seconds = 0;
    let rested = new Map<string, StudyRested>();
    let on: string | null = null;
    let counted = false; // this rest on `on` is already one of its times
    let active = Date.now();

    const moved = () => {
      active = Date.now();
    };
    const over = (e: PointerEvent) => {
      const next = e.pointerType === 'touch' ? null : thingAt(e.target); // a finger does not hover
      if (next !== on) {
        on = next;
        counted = false;
      }
    };
    const out = (e: PointerEvent) => {
      if (e.relatedTarget === null) {
        on = null;
      }
    };
    const tick = () => {
      const still = Date.now() - active;
      if (document.visibilityState !== 'visible' || still >= awayMs) {
        return;
      }
      seconds += 1;
      if (on !== null && still < parkedMs) {
        const before = rested.get(on) ?? { name: on, seconds: 0, times: 0 };
        rested.set(on, { name: on, seconds: before.seconds + 1, times: before.times + (counted ? 0 : 1) });
        counted = true;
      }
    };
    const send = () => {
      if (seconds > 0) {
        void tellAttention(place, seconds, [...rested.values()]);
        seconds = 0;
        rested = new Map();
      }
    };
    const hidden = () => document.visibilityState === 'hidden' && send();

    const ticking = setInterval(tick, 1000);
    const sending = setInterval(send, sendMs);
    const moves = ['pointermove', 'pointerdown', 'keydown', 'scroll', 'wheel'] as const;
    moves.forEach((m) => document.addEventListener(m, moved, { passive: true, capture: true }));
    document.addEventListener('pointerover', over);
    document.addEventListener('pointerout', out);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      clearInterval(ticking);
      clearInterval(sending);
      moves.forEach((m) => document.removeEventListener(m, moved, { capture: true }));
      document.removeEventListener('pointerover', over);
      document.removeEventListener('pointerout', out);
      document.removeEventListener('visibilitychange', hidden);
      send();
    };
  }, [place]);
}
