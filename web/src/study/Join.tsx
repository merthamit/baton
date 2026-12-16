import { useId, useState } from 'react';
import { ApiError } from '../api/client';
import { fieldworkTexts } from '../i18n/fieldwork';
import { useT } from '../i18n/LanguageProvider';
import { Tablets } from './Blister';
import { SignIn, type Door } from './SignIn';
import { Split } from './Split';
import { isLeft, joinedWith } from './left';
import { joinSession } from './studyClient';

/** The entry code a researcher put in the link (`?kod=`), so that the nurse only presses Start. */
export function linkCode(search: string): string | undefined {
  const code = (new URLSearchParams(search).get('kod') ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return code.length === 6 && !isLeft(code) ? code : undefined;
}

/** What somebody of the research team came for. */
export type TeamWay = 'sign-in' | 'register';

interface JoinProps {
  onOpen: (sessionId: string) => void;
  /** The kind of sign-in this page offers; none on a nurse's own tablet. */
  door?: Door;
  onSignedIn?: () => void;
  /** The research team came straight here from the opening. */
  team?: TeamWay;
}

/** A tablet or phone starts here: the six-character code opens the nurse's own session, also after a pause of days. */
export function Join({ onOpen, door, onSignedIn, team }: JoinProps) {
  const { lang } = useT();
  const text = fieldworkTexts[lang];
  const id = useId();
  const [code, setCode] = useState(() => linkCode(window.location.search) ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [researcher, setResearcher] = useState<TeamWay | undefined>(door === 'choose' ? 'sign-in' : team);
  const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, '');

  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      const { sessionId } = await joinSession(clean);
      joinedWith(sessionId, clean);
      onOpen(sessionId);
    } catch (e) {
      setError(e instanceof ApiError && e.status === 404 ? text.joinWrong : door === 'web' ? text.webOffline : text.joinOffline);
      setBusy(false);
    }
  };

  if (researcher && door && onSignedIn) {
    return <SignIn door={door} registering={researcher === 'register'} onSignedIn={onSignedIn} onBack={() => setResearcher(undefined)} />;
  }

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
          {door && (
            <div className="join-team">
              <button type="button" className="btn" onClick={() => setResearcher('sign-in')}>
                {text.signInLink}
              </button>
              {door === 'web' && (
                <button type="button" className="btn" onClick={() => setResearcher('register')}>
                  {text.registerGo}
                </button>
              )}
            </div>
          )}
        </form>
      </Split>
    </article>
  );
}
