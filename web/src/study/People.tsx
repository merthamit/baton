import { useEffect, useId, useState } from 'react';
import { ApiError } from '../api/client';
import { fieldworkTexts } from '../i18n/fieldwork';
import { useT } from '../i18n/LanguageProvider';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Tablets } from './Blister';
import { EditSession } from './EditSession';
import { FileButton } from './FileButton';
import { RemoteCode } from './RemoteCode';
import {
  backupUrl,
  deleteStudySession,
  exportUrl,
  refusalOf,
  restoreBackup,
  sessionExportUrl,
  screenOf,
  startManySessions,
  startStudySession,
  type StudyCondition,
  type StudyOverview,
  type StudySessionSummary,
} from './studyClient';

const spaced = (code: string) => `${code.slice(0, 3)}-${code.slice(3)}`;
const filters = ['all', 'InProgress', 'Completed', 'Withdrawn'] as const;

interface PeopleProps {
  overview: StudyOverview;
  /** `keep`: the researcher tries it out and stays signed in. */
  onOpen: (sessionId: string, keep?: boolean) => void;
  /** Fetches the overview again. */
  onChanged: () => Promise<void>;
}

/** Running the study: open the next session or many codes at once, watch the balance, keep a backup, see who finished. */
export function People({ overview, onOpen, onChanged }: PeopleProps) {
  const { t, lang } = useT();
  const text = fieldworkTexts[lang];
  const codeId = useId();
  const countId = useId();
  const [typed, setTyped] = useState<string | null>(null);
  const [choice, setChoice] = useState(overview.offersAi);
  const [count, setCount] = useState('12');
  const [error, setError] = useState<{ at: 'one' | 'many' | 'backup'; text: string } | null>(null);
  const [notice, setNotice] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<(typeof filters)[number]>('all');
  const [asking, setAsking] = useState<(() => void) | null>(null);
  const [editing, setEditing] = useState<StudySessionSummary | null>(null);
  const [deleting, setDeleting] = useState<StudySessionSummary | null>(null);
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    if (!printing) {
      return undefined;
    }
    document.body.classList.add('printing-slips');
    const done = () => setPrinting(false);
    window.addEventListener('afterprint', done);
    window.print();
    return () => {
      document.body.classList.remove('printing-slips');
      window.removeEventListener('afterprint', done);
    };
  }, [printing]);

  const withAi = overview.offersAi && (overview.conditions === null ? choice : overview.conditions === 'ABC');
  const conditions: StudyCondition[] = withAi ? ['A', 'B', 'C'] : ['A', 'B'];
  const code = typed ?? (withAi ? overview.nextCodes.abc : overview.nextCodes.ab) ?? '';
  const when = (iso: string) => new Date(iso).toLocaleString(lang === 'tr' ? 'tr-TR' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' });

  const own = overview.sessions.filter((s) => s.current);
  const old = overview.sessions.length - own.length;
  const having = (f: (s: StudySessionSummary) => boolean) => own.filter(f).length;
  const finished = having((s) => s.status === 'Completed');
  const waiting = own.filter((s) => s.status === 'InProgress' && !s.begun);
  const shown = overview.sessions.filter((s) => filter === 'all' || s.status === filter);
  const { booklets, fewestAnswers, mostAnswers } = overview.balance;
  const address = overview.joinAddresses[0];

  // The first answer locks the experts' key, also an answer given only to try it out.
  const unapproved = !overview.madeUp && overview.approved < overview.caseCount && own.every((s) => s.answered === 0);
  const careful = (go: () => Promise<void>) => {
    if (unapproved) {
      setAsking(() => () => void go());
    } else {
      void go();
    }
  };

  const start = async (keep = false) => {
    setBusy(true);
    setError(null);
    try {
      onOpen((await startStudySession(code.trim(), conditions)).sessionId, keep);
    } catch (e) {
      setError({ at: 'one', text: t.studyRefusal(e instanceof ApiError ? e.type : undefined) });
      await onChanged(); // the suggested code may be out of date
    } finally {
      setBusy(false);
    }
  };

  const startMany = async () => {
    setBusy(true);
    setError(null);
    try {
      await startManySessions(Number(count), conditions);
      await onChanged();
    } catch (e) {
      setError({ at: 'many', text: refusalOf(e) === 'bad-count' ? text.refusedCount : text.failed });
    } finally {
      setBusy(false);
    }
  };

  const restore = async ([file]: File[]) => {
    setBusy(true);
    setError(null);
    setNotice([]);
    try {
      const done = await restoreBackup(file!);
      setNotice([
        text.restored(done.added, done.updated, done.unchanged),
        ...(done.deleted > 0 ? [text.restoredDeleted(done.deleted)] : []),
        ...(done.conflicts.length > 0 ? [text.restoredConflicts(done.conflicts.join(', '))] : []),
      ]);
      await onChanged();
    } catch (e) {
      setError({ at: 'backup', text: text.refusals[refusalOf(e) ?? ''] ?? text.failed });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (session: StudySessionSummary) => {
    setDeleting(null);
    try {
      await deleteStudySession(session.id);
    } catch {
      // already gone: the list shows the server's state
    }
    await onChanged();
  };

  const problem = (at: 'one' | 'many' | 'backup') =>
    error?.at === at && (
      <p className="study-error" role="alert">
        {error.text}
      </p>
    );

  return (
    <>
      {overview.approved < overview.caseCount && !overview.madeUp && (
        <p className="heads-up" role="note">
          {text.notApproved}
        </p>
      )}
      <RemoteCode address={address} conditions={conditions} careful={careful} onChanged={onChanged} />
      <dl className="tiles">
        <div className="wide">
          <dt>{text.finished}</dt>
          <dd>
            {finished}
            {overview.target > 0 && <small> / {overview.target}</small>}
          </dd>
          {overview.target > 0 && (
            <dd className="tile-bar" aria-hidden="true">
              <span style={{ width: `${Math.min(100, (100 * finished) / overview.target)}%` }} />
            </dd>
          )}
        </div>
        <div>
          <dt>{text.openNow}</dt>
          <dd>{having((s) => s.status === 'InProgress' && s.begun)}</dd>
        </div>
        <div>
          <dt>{text.prepared}</dt>
          <dd>{waiting.length}</dd>
        </div>
        <div>
          <dt>{text.withdrew}</dt>
          <dd>{having((s) => s.status === 'Withdrawn')}</dd>
        </div>
      </dl>

      <section className="study-split next-one">
        <header className="study-plate">
          <div className="plate-words">
            <h2>{text.oneTitle}</h2>
            <p>{text.oneNote(overview.casesEach)}</p>
          </div>
          <Tablets name="desk" />
        </header>
        <form
          className="study-body study-start"
          onSubmit={(e) => {
            e.preventDefault();
            careful(() => start());
          }}
        >
          <label htmlFor={codeId}>{t.studyCode}</label>
          <input id={codeId} className="study-input mono" value={code} maxLength={20} autoComplete="off" spellCheck={false} onChange={(e) => setTyped(e.target.value)} />
          <p className="muted small">{t.studyCodeHint}</p>

          <p className="study-label">{t.studyConditions}</p>
          {overview.conditions === null && (
            <div className="seg" role="group" aria-label={t.studyConditions}>
              <button type="button" aria-pressed={!withAi} onClick={() => setChoice(false)}>
                A + B
              </button>
              <button type="button" aria-pressed={withAi} disabled={!overview.offersAi} onClick={() => setChoice(true)}>
                A + B + C
              </button>
            </div>
          )}
          <ul className="condition-list">
            {conditions.map((c) => (
              <li key={c}>
                <span className="mono">{c}</span> {t.studyScreenName(screenOf(c))}
              </li>
            ))}
          </ul>
          <p className="muted small">
            {overview.conditions !== null && `${text.planned}. `}
            {overview.offersAi ? t.studyConditionsHint : t.studyNoAi}
          </p>
          {problem('one')}
          <div className="study-actions">
            <button type="submit" className="btn primary" disabled={busy || code.trim() === ''}>
              {t.studyStart}
            </button>
            <button type="button" className="btn" disabled={busy || code.trim() === ''} onClick={() => careful(() => start(true))}>
              {text.tryMyself}
            </button>
          </div>
          <p className="muted small">{text.tryMyselfNote}</p>
        </form>
      </section>

      <div className="study-pair">
        <section className="study-card">
          <h2>{text.manyTitle}</h2>
          <p className="study-note">{text.manyNote}</p>
          <form
            className="inline-form"
            onSubmit={(e) => {
              e.preventDefault();
              careful(startMany);
            }}
          >
            <label htmlFor={countId}>{text.manyCount}</label>
            <input id={countId} className="study-input mono" type="number" min={1} max={100} value={count} onChange={(e) => setCount(e.target.value)} />
            <button type="submit" className="btn" disabled={busy || !(Number(count) >= 1)}>
              {text.manyGo}
            </button>
          </form>
          {problem('many')}
          {address ? (
            <p className="join-address">
              {text.addressTitle}: <strong className="mono">{address}</strong>
            </p>
          ) : (
            <p className="study-note small">{text.addressOff}</p>
          )}
          {waiting.length > 0 && (
            <div className="button-row">
              <button type="button" className="btn" onClick={() => setPrinting(true)}>
                {text.slips} ({waiting.length})
              </button>
            </div>
          )}
        </section>

        <section className="study-card">
          <h2>{text.balanceTitle}</h2>
          <ul className="balance">
            {booklets.map((b) => {
              const most = Math.max(1, ...booklets.map((x) => x.completed + x.open), Math.ceil(overview.target / booklets.length));
              return (
                <li key={b.booklet}>
                  <span>{text.booklet(b.booklet)}</span>
                  <span className="balance-track" aria-hidden="true">
                    <span data-kind="done" style={{ width: `${(100 * b.completed) / most}%` }} />
                    <span data-kind="open" style={{ width: `${(100 * b.open) / most}%` }} />
                  </span>
                  <span>
                    {b.completed} {text.balanceDone}, {b.open} {text.balanceOpen}
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="study-note small">{text.balanceNote(fewestAnswers, mostAnswers)}</p>
        </section>
      </div>

      <section className="study-card">
        <div className="study-sessions-head">
          <h2>{t.studySessions}</h2>
          <div className="seg" role="group" aria-label={text.show}>
            {filters.map((f) => (
              <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>
                {text.filters[f]}
              </button>
            ))}
          </div>
        </div>
        {old > 0 && <p className="study-note small">{text.oldVersionNote(old)}</p>}
        {overview.sessions.length === 0 ? (
          <p className="muted">{t.studyNoSessions}</p>
        ) : shown.length === 0 ? (
          <p className="muted">{text.nobody}</p>
        ) : (
          <div className="sessions-table">
            <table className="study-table">
              <thead>
                <tr>
                  <th scope="col">{t.studyColCode}</th>
                  <th scope="col">{text.colJoin}</th>
                  <th scope="col">{text.colBooklet}</th>
                  <th scope="col">{t.studyColSet}</th>
                  <th scope="col">{t.studyColStarted}</th>
                  <th scope="col">{t.studyColProgress}</th>
                  <th scope="col">{t.studyColStatus}</th>
                  <th scope="col">
                    <span className="visually-hidden">{t.studyOpen}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.map((s) => (
                  <tr key={s.id}>
                    <th scope="row" className="mono">
                      {s.participant}
                      {s.note && <small className="session-note">{s.note}</small>}
                    </th>
                    <td className="mono" data-label={text.colJoin}>{s.status === 'InProgress' ? spaced(s.joinCode) : '–'}</td>
                    <td data-label={text.colBooklet}>{s.current ? s.booklet : '–'}</td>
                    <td className="mono" data-label={t.studyColSet}>{s.conditionSet.split('').join(' + ')}</td>
                    <td data-label={t.studyColStarted}>{when(s.startedAt)}</td>
                    <td className="mono" data-label={t.studyColProgress}>
                      {s.answered} / {s.total}
                    </td>
                    <td data-status={s.status} data-label={t.studyColStatus}>
                      <span>
                        {s.status === 'InProgress' && !s.begun ? text.notBegun : t.studyStatusName(s.status)}
                        {!s.current && <span className="tag">{text.oldVersion}</span>}
                      </span>
                    </td>
                    <td className="study-row-actions">
                      <div>
                        {s.status === 'InProgress' && (
                          <button type="button" className="btn" onClick={() => onOpen(s.id)}>
                            {t.studyOpen}
                          </button>
                        )}
                        {s.current && s.answered > 0 && (
                          <a className="btn" href={sessionExportUrl(s.id)} download aria-label={text.csvOf(s.participant)}>
                            {t.studyDownload}
                          </a>
                        )}
                        <button type="button" className="btn" aria-label={text.editOf(s.participant)} onClick={() => setEditing(s)}>
                          {text.edit}
                        </button>
                        <button type="button" className="btn danger-outline" onClick={() => setDeleting(s)}>
                          {t.studyDelete}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="study-card">
        <h2>{text.backupTitle}</h2>
        <p className="study-note">{text.backupNote}</p>
        <p className="small">{overview.backedUpAt ? text.backupKept(when(overview.backedUpAt)) : text.backupNone}</p>
        {overview.lost && (
          <p className="study-error" role="alert">
            {text.backupLost(overview.lost.sessions, overview.lost.experts, overview.lost.file)}
          </p>
        )}
        {problem('backup')}
        <div aria-live="polite">
          {notice.map((line) => (
            <p key={line} className="study-good">
              {line}
            </p>
          ))}
        </div>
        <div className="button-row">
          <a className="btn" href={backupUrl} download>
            {text.backupDownload}
          </a>
          <FileButton label={text.backupRestore} accept=".zip,application/zip" disabled={busy} onFiles={restore} />
          <a className="btn" href={exportUrl} download>
            {text.csvAll}
          </a>
        </div>
      </section>

      {printing && (
        <div className="slips">
          {waiting.map((s) => (
            <div key={s.id} className="slip">
              <strong>
                {text.slipTitle} · <span className="mono">{s.participant}</span>
              </strong>
              {address && (
                <p>
                  {text.slipAddress}: <span className="mono">{address}</span>
                </p>
              )}
              <p>
                {text.slipCode}: <b className="mono">{spaced(s.joinCode)}</b>
              </p>
              <small>{text.slipNote}</small>
            </div>
          ))}
        </div>
      )}
      {asking && (
        <ConfirmDialog
          title={text.unapprovedTitle}
          cancelFirst
          cancelLabel={text.unapprovedStop}
          confirmLabel={text.unapprovedGo}
          onCancel={() => setAsking(null)}
          onConfirm={() => {
            setAsking(null);
            asking();
          }}
        >
          <p>{text.unapproved(overview.caseCount - overview.approved, overview.caseCount)}</p>
          {!overview.online && <p>{text.unapprovedTry}</p>}
        </ConfirmDialog>
      )}
      {editing && (
        <EditSession
          session={editing}
          onCancel={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void onChanged();
          }}
        />
      )}
      {deleting && <ConfirmDialog title={t.studyDeleteTitle(deleting.participant)} tone="danger" onConfirm={() => void remove(deleting)} onCancel={() => setDeleting(null)} />}
    </>
  );
}
