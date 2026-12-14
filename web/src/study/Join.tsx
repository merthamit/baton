import { useId, useState } from 'react';
import { ApiError } from '../api/client';
import { fieldworkTexts } from '../i18n/fieldwork';
import { useT } from '../i18n/LanguageProvider';
import { Tablets } from './Blister';
import { Split } from './Split';
import { joinSession } from './studyClient';

/** A tablet or phone starts here: the six-character code opens the nurse's own session, also after a pause of days. */
export function Join({ onOpen }: { onOpen: (sessionId: string) => void }) {
  const { lang } = useT();
  const text = fieldworkTexts[lang];
  const id = useId();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, '');

  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      onOpen((await joinSession(clean)).sessionId);
    } catch (e) {
      setError(e instanceof ApiError && e.status === 404 ? text.joinWrong : text.joinOffline);
      setBusy(false);
    }
  };

  return (
    <article className="study-case">
      <Split title={text.joinTitle} note={text.joinNote} art={<Tablets name="start" />}>
        <form
          className="join"
          onSubmit={(e) => {
            e.preventDefault();
            void go();
          }}
        >
          <label htmlFor={id} className="study-label">
            {text.joinCode}
          </label>
          <input
            id={id}
            className="study-input mono join-code"
            value={code}
            maxLength={9}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            placeholder="ABC-234"
            onChange={(e) => setCode(e.target.value.toUpperCase())}
          />
          {error && (
            <p className="study-error" role="alert">
              {error}
            </p>
          )}
          <div className="study-actions">
            <button type="submit" className="btn confirm" disabled={busy || clean.length !== 6}>
              {text.joinGo}
            </button>
          </div>
        </form>
      </Split>
    </article>
  );
}
