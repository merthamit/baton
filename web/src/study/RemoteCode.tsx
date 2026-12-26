import { useId, useState } from 'react';
import { fieldworkTexts } from '../i18n/fieldwork';
import { useT } from '../i18n/LanguageProvider';
import { refusalOf, startManySessions, type StudyCondition } from './studyClient';

const spaced = (code: string) => `${code.slice(0, 3)}-${code.slice(3)}`;

interface RemoteCodeProps {
  /** Where phones reach Baton; missing when only this computer can open it. */
  address: string | undefined;
  conditions: StudyCondition[];
  /** Asks first while the experts' key is not approved. */
  careful: (go: () => Promise<void>) => void;
  onChanged: () => Promise<void>;
}

interface Made {
  participant: string;
  joinCode: string;
}

/**
 * The way for a nurse who is not at the researcher's desk: one press makes her code, and the link carries it, so on her
 * phone she only presses Start. The same as "prepare for a group" with one person, said in three steps.
 */
export function RemoteCode({ address, conditions, careful, onChanged }: RemoteCodeProps) {
  const { lang } = useT();
  const text = fieldworkTexts[lang];
  const titleId = useId();
  const [made, setMade] = useState<Made | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const make = async () => {
    setBusy(true);
    setFailed(null);
    setCopied(false);
    try {
      const done = await startManySessions(1, conditions);
      const first = done.codes?.[0];
      setMade(first ? { participant: first.participant, joinCode: first.joinCode } : null);
      await onChanged();
    } catch (e) {
      setFailed(refusalOf(e) === 'bad-count' ? text.refusedCount : text.failed);
    } finally {
      setBusy(false);
    }
  };

  const link = made && address ? `${address}?kod=${made.joinCode}` : null;
  const onlyHere = link !== null && /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(link);
  const message = made ? text.remoteMessage(link ?? address ?? '', spaced(made.joinCode)) : '';
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section className="study-card remote-code" aria-labelledby={titleId}>
      <h2 id={titleId}>{text.remoteTitle}</h2>
      <ol className="remote-steps">
        {text.remoteSteps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      {!address && <p className="study-note small">{text.remoteOff}</p>}
      <div className="button-row">
        <button type="button" className={made ? 'btn remote-go' : 'btn primary remote-go'} disabled={busy} onClick={() => careful(make)}>
          {made ? text.remoteAgain : text.remoteGo}
        </button>
      </div>
      {failed && (
        <p className="study-error" role="alert">
          {failed}
        </p>
      )}
      {made && (
        <div className="remote-made" aria-live="polite">
          <dl>
            <div>
              <dt>{text.remoteCode}</dt>
              <dd className="remote-big mono">{spaced(made.joinCode)}</dd>
            </div>
            <div>
              <dt>{text.remoteWho}</dt>
              <dd className="mono">{made.participant}</dd>
            </div>
            {link && (
              <div className="remote-link">
                <dt>{text.remoteLink}</dt>
                <dd className="mono">{link}</dd>
              </div>
            )}
          </dl>
          {onlyHere && <p className="remote-only-here small">{text.remoteOnlyHere}</p>}
          <div className="button-row">
            <button type="button" className="btn primary" onClick={() => void copy()}>
              {text.remoteCopy}
            </button>
            <a className="btn" href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer">
              {text.remoteWhatsApp}
            </a>
          </div>
          {copied && <p className="study-good small">{text.remoteCopied}</p>}
        </div>
      )}
      <p className="study-note small">{text.remoteNote}</p>
    </section>
  );
}
