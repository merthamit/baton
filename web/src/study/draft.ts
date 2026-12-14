import { useCallback, useEffect, useState } from 'react';

// What a participant has chosen but not yet saved, kept in this browser so a reload, a closed lid or a power cut loses
// nothing. A step's draft goes when the step is saved, and all of them when the session ends or is deleted.

const prefix = 'baton-draft:';

export const draftKey = (session: string, step: string) => `${prefix}${session}:${step}`;

export function readDraft<T>(key: string | undefined): T | null {
  if (!key) {
    return null;
  }
  try {
    const kept = window.localStorage.getItem(key);
    return kept === null ? null : (JSON.parse(kept) as T);
  } catch {
    return null; // storage is blocked or the text is broken: start empty
  }
}

export function writeDraft(key: string | undefined, value: unknown) {
  if (!key) {
    return;
  }
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage is blocked or full: the page still works, a reload just starts this step again
  }
}

/** Drops one step's draft, or with a session id every draft of that session. */
export function clearDrafts(session: string, step?: string) {
  try {
    const start = draftKey(session, step ?? '');
    for (const key of Object.keys(window.localStorage)) {
      if (step === undefined ? key.startsWith(start) : key === start) {
        window.localStorage.removeItem(key);
      }
    }
  } catch {
    // nothing was kept
  }
}

/** State of a form that survives a reload. Without a key it is ordinary state. */
export function useDraft<T extends object>(key: string | undefined, empty: T): [T, (change: Partial<T>) => void] {
  const [value, setValue] = useState<T>(() => ({ ...empty, ...readDraft<Partial<T>>(key) }));
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (touched) {
      writeDraft(key, value);
    }
  }, [key, value, touched]);
  const change = useCallback((part: Partial<T>) => {
    setTouched(true);
    setValue((before) => ({ ...before, ...part }));
  }, []);
  return [value, change];
}

/** True while the page cannot be seen: another tab or app is in front, or the phone is locked. */
export function usePageHidden() {
  const [hidden, setHidden] = useState(() => document.visibilityState === 'hidden');
  useEffect(() => {
    const look = () => setHidden(document.visibilityState === 'hidden');
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, []);
  return hidden;
}
