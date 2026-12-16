/**
 * A tablet is shared. Once a nurse has gone home from her session, the browser's history must not take the next nurse back
 * into it: neither its address nor the link with her code opens it again in this tab. She comes back by typing her code.
 */
const leftKey = 'baton-left';
const joinedKey = 'baton-joined';

const read = <T>(key: string, empty: T): T => {
  try {
    return (JSON.parse(window.sessionStorage.getItem(key) ?? 'null') as T | null) ?? empty;
  } catch {
    return empty;
  }
};
const write = (key: string, value: unknown) => {
  try {
    window.sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // private mode without storage: the history then stays as it is
  }
};

/** A session id or an entry code that was left in this tab. */
export const isLeft = (value: string) => read<string[]>(leftKey, []).includes(value);

/** The code this session was opened with here, to forget it with the session. */
export const joinedWith = (sessionId: string, code: string) => write(joinedKey, { ...read<Record<string, string>>(joinedKey, {}), [sessionId]: code });

export const leave = (sessionId: string) => {
  const code = read<Record<string, string>>(joinedKey, {})[sessionId];
  write(leftKey, [...new Set([...read<string[]>(leftKey, []), sessionId, ...(code ? [code] : [])])]);
};

/** Opened again on purpose: by its code or by the researcher. */
export const reopen = (sessionId: string) => {
  const code = read<Record<string, string>>(joinedKey, {})[sessionId];
  write(leftKey, read<string[]>(leftKey, []).filter((x) => x !== sessionId && x !== code));
};
