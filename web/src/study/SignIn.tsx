import { useId, useState } from 'react';
import { fieldworkTexts } from '../i18n/fieldwork';
import { useT } from '../i18n/LanguageProvider';
import { Tablets } from './Blister';
import { Split } from './Split';
import { choosePassword, refusalOf, register, signIn } from './studyClient';

/** The web: everybody has a name. A desk: one password, chosen at the first start. */
export type Door = 'web' | 'desk' | 'choose';

const shortest = 8;

interface SignInProps {
  door: Door;
  /** Opens on the page for somebody new. */
  registering?: boolean;
  onSignedIn: () => void;
  onBack: () => void;
}

/** The research team's way in. On the web somebody new registers here and then waits until the admin gives a role. */
export function SignIn({ door, registering = false, onSignedIn, onBack }: SignInProps) {
  const { lang } = useT();
  const text = fieldworkTexts[lang];
  const id = useId();
  const [joining, setJoining] = useState(registering);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [registered, setRegistered] = useState(false);

  const fresh = joining || door === 'choose'; // a new password: typed twice
  const turn = (next: boolean) => {
    setJoining(next);
    setError(null);
    setAgain('');
    setPassword('');
  };

  const go = async () => {
    if (fresh && password.length < shortest) {
      setError(text.signInShort(shortest));
      return;
    }
    if (fresh && password !== again) {
      setError(text.signInDiffer);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (joining) {
        await register(name, password);
        setRegistered(true);
        turn(false);
      } else {
        await (door === 'choose' ? choosePassword(password) : signIn(password, name));
        onSignedIn();
        return;
      }
    } catch (e) {
      setRegistered(false);
      setError(text.signInErrors[refusalOf(e) ?? ''] ?? (door === 'web' ? text.webOffline : text.failed));
    }
    setBusy(false);
  };

  const title = joining ? text.registerTitle : door === 'choose' ? text.chooseTitle : text.signInTitle;
  const note = joining ? text.registerNote : door === 'choose' ? text.chooseNote : door === 'desk' ? text.deskNote : text.signInNote;
  return (
    <article className="study-case">
      <Split title={title} note={note} art={<Tablets name="start" />}>
        <form
          className="join"
          onSubmit={(e) => {
            e.preventDefault();
            void go();
          }}
        >
          {registered && (
            <p className="study-good" role="status">
              {text.registered}
            </p>
          )}
          {door === 'web' && (
            <>
              <label htmlFor={`${id}-name`} className="study-label">
                {text.signInName}
              </label>
              <input
                id={`${id}-name`}
                className="study-input password"
                autoComplete="username"
                maxLength={60}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </>
          )}
          <label htmlFor={`${id}-password`} className="study-label">
            {fresh ? text.signInNew : text.signInPassword}
          </label>
          <input
            id={`${id}-password`}
            className="study-input password"
            type="password"
            autoComplete={fresh ? 'new-password' : 'current-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {fresh && (
            <>
              <label htmlFor={`${id}-again`} className="study-label">
                {text.signInAgain}
              </label>
              <input
                id={`${id}-again`}
                className="study-input password"
                type="password"
                autoComplete="new-password"
                value={again}
                onChange={(e) => setAgain(e.target.value)}
              />
            </>
          )}
          {error && (
            <p className="study-error" role="alert">
              {error}
            </p>
          )}
          <div className="study-actions">
            <button type="submit" className="btn confirm" disabled={busy || password === '' || (door === 'web' && name.trim().length < 3)}>
              {joining ? text.registerGo : door === 'choose' ? text.chooseGo : text.signInGo}
            </button>
          </div>
          {door === 'web' && (
            <button type="button" className="btn" onClick={() => turn(!joining)}>
              {joining ? text.registerBack : text.registerLink}
            </button>
          )}
          {door === 'desk' && <p className="study-note small">{text.deskForgot}</p>}
          {door !== 'choose' && (
            <button type="button" className="link-button" onClick={onBack}>
              {text.signInBack}
            </button>
          )}
        </form>
      </Split>
    </article>
  );
}
