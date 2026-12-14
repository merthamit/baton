import { useId, useState } from 'react';
import { fieldworkTexts } from '../i18n/fieldwork';
import { useT } from '../i18n/LanguageProvider';
import { changeName, changePassword, refusalOf, type StudyOverview } from './studyClient';

/** What somebody who is signed in changes for themselves: the password and, with an account, the name. */
export function Profile({ overview, onChanged }: { overview: StudyOverview; onChanged: () => Promise<void> }) {
  const { lang } = useT();
  const text = fieldworkTexts[lang];
  const id = useId();
  const admin = overview.role === 'Admin';
  const shortest = overview.online && admin ? 12 : 8;
  const [name, setName] = useState(overview.name);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<'name' | 'password' | null>(null);
  const [error, setError] = useState<{ at: 'name' | 'password'; text: string } | null>(null);

  const run = async (at: 'name' | 'password', step: () => Promise<void>) => {
    setBusy(true);
    setDone(null);
    setError(null);
    try {
      await step();
      setDone(at);
      await onChanged();
    } catch (e) {
      const why = refusalOf(e) ?? '';
      setError({ at, text: why === 'wrong-password' ? text.profileWrong : (text.signInErrors[why] ?? text.failed) });
    }
    setBusy(false);
  };

  const savePassword = () => {
    const wrong = next.length < shortest ? text.signInShort(shortest) : next !== again ? text.signInDiffer : null;
    if (wrong) {
      setDone(null);
      setError({ at: 'password', text: wrong });
      return;
    }
    void run('password', async () => {
      await changePassword(current, next);
      setCurrent('');
      setNext('');
      setAgain('');
    });
  };

  const said = (at: 'name' | 'password') => (
    <>
      {error?.at === at && (
        <p className="study-error" role="alert">
          {error.text}
        </p>
      )}
      {done === at && (
        <p className="study-good" role="status">
          {at === 'name' ? text.profileNameSaved : text.profilePasswordSaved}
        </p>
      )}
    </>
  );
  const field = (key: string, label: string, value: string, set: (v: string) => void, auto: string) => (
    <>
      <label htmlFor={`${id}-${key}`} className="study-label">
        {label}
      </label>
      <input id={`${id}-${key}`} className="study-input password" type="password" autoComplete={auto} value={value} onChange={(e) => set(e.target.value)} />
    </>
  );

  return (
    <section className="study-card profile">
      <h2>{text.profileTitle}</h2>
      <p className="study-note">
        {text.profileRole}: <strong>{admin ? (overview.online ? text.visitAdmin : text.visitDesk) : text.roles[overview.role as 'Viewer' | 'Researcher']}</strong>
      </p>
      {overview.online && !admin && (
        <form
          className="join"
          onSubmit={(e) => {
            e.preventDefault();
            void run('name', () => changeName(name));
          }}
        >
          <h3>{text.profileName}</h3>
          <label htmlFor={`${id}-name`} className="study-label">
            {text.signInName}
          </label>
          <input id={`${id}-name`} className="study-input password" autoComplete="username" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
          <p className="study-note small">{text.profileNameNote}</p>
          {said('name')}
          <button type="submit" className="btn confirm" disabled={busy || name.trim().length < 3 || name.trim() === overview.name}>
            {text.profileNameSave}
          </button>
        </form>
      )}
      <form
        className="join"
        onSubmit={(e) => {
          e.preventDefault();
          savePassword();
        }}
      >
        <h3>{text.profilePassword}</h3>
        {field('current', text.profileCurrent, current, setCurrent, 'current-password')}
        {field('next', text.signInNew, next, setNext, 'new-password')}
        {field('again', text.signInAgain, again, setAgain, 'new-password')}
        {said('password')}
        <button type="submit" className="btn confirm" disabled={busy || current === '' || next === '' || again === ''}>
          {text.profilePasswordSave}
        </button>
      </form>
    </section>
  );
}
