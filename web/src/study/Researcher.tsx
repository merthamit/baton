import { useCallback, useEffect, useId, useState } from 'react';
import { ApiError } from '../api/client';
import { useT } from '../i18n/LanguageProvider';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { deleteStudySession, exportUrl, fetchStudy, startStudySession, type StudyCondition, type StudyOverview, type StudySessionSummary } from './studyClient';

/** The researcher's screen: the case file, start a participant (code + conditions), the sessions so far, the CSV. */
export function Researcher({ onOpen }: { onOpen: (sessionId: string) => void }) {
  const { t, lang } = useT();
  const codeId = useId();
  const [overview, setOverview] = useState<StudyOverview | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [code, setCode] = useState('');
  const [withAi, setWithAi] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<StudySessionSummary | null>(null);

  const load = useCallback(async () => {
    try {
      setOverview(await fetchStudy());
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loadFailed) {
    return (
      <div className="alert" role="alert">
        <p>{t.studyLoadError}</p>
        <button type="button" className="btn" onClick={() => void load()}>
          {t.retry}
        </button>
      </div>
    );
  }
  if (!overview) {
    return <p className="muted">{t.studyLoading}</p>;
  }

  const start = async () => {
    const conditions: StudyCondition[] = withAi && overview.offersAi ? ['A', 'B', 'C'] : ['A', 'B'];
    setBusy(true);
    setError(null);
    try {
      const started = await startStudySession(code.trim(), conditions);
      onOpen(started.sessionId);
    } catch (e) {
      setError(t.studyRefusal(e instanceof ApiError ? e.type : undefined));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (session: StudySessionSummary) => {
    setDeleting(null);
    try {
      await deleteStudySession(session.id);
    } catch {
      // already gone: the list below shows the server's state
    }
    await load();
  };

  const when = (iso: string) => new Date(iso).toLocaleString(lang === 'tr' ? 'tr-TR' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' });

  return (
    <div className="study-researcher">
      <p className="muted">{t.studyFileLine(overview.studyId, overview.version, overview.caseCount)}</p>

      <section className="study-card">
        <h2>{t.studyStartTitle}</h2>
        <form
          className="study-start"
          onSubmit={(e) => {
            e.preventDefault();
            void start();
          }}
        >
          <label htmlFor={codeId}>{t.studyCode}</label>
          <input id={codeId} className="study-input mono" value={code} maxLength={20} autoComplete="off" spellCheck={false} onChange={(e) => setCode(e.target.value)} />
          <p className="muted small">{t.studyCodeHint}</p>

          <p className="study-label">{t.studyConditions}</p>
          <div className="seg" role="group" aria-label={t.studyConditions}>
            <button type="button" aria-pressed={!withAi} onClick={() => setWithAi(false)}>
              A + B
            </button>
            <button type="button" aria-pressed={withAi} disabled={!overview.offersAi} onClick={() => setWithAi(true)}>
              A + B + C
            </button>
          </div>
          <p className="muted small">{overview.offersAi ? t.studyConditionsHint : t.studyNoAi}</p>

          {error && (
            <p className="study-error" role="alert">
              {error}
            </p>
          )}
          <div className="study-actions">
            <button type="submit" className="btn primary" disabled={busy || code.trim() === ''}>
              {t.studyStart}
            </button>
          </div>
        </form>
      </section>

      <section className="study-card">
        <div className="study-sessions-head">
          <h2>{t.studySessions}</h2>
          <a className="btn" href={exportUrl} download>
            {t.studyDownload}
          </a>
        </div>
        {overview.sessions.length === 0 ? (
          <p className="muted">{t.studyNoSessions}</p>
        ) : (
          <div className="tablewrap">
            <table className="study-table">
              <thead>
                <tr>
                  <th scope="col">{t.studyColCode}</th>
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
                {overview.sessions.map((s) => (
                  <tr key={s.id}>
                    <th scope="row" className="mono">
                      {s.participant}
                    </th>
                    <td className="mono">{s.conditionSet.split('').join(' + ')}</td>
                    <td>{when(s.startedAt)}</td>
                    <td className="mono">
                      {s.answered} / {s.total}
                    </td>
                    <td data-status={s.status}>{t.studyStatusName(s.status)}</td>
                    <td className="study-row-actions">
                      {s.status === 'InProgress' && (
                        <button type="button" className="btn" onClick={() => onOpen(s.id)}>
                          {t.studyOpen}
                        </button>
                      )}
                      <button type="button" className="btn danger-outline" onClick={() => setDeleting(s)}>
                        {t.studyDelete}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {deleting && <ConfirmDialog title={t.studyDeleteTitle(deleting.participant)} tone="danger" onConfirm={() => void remove(deleting)} onCancel={() => setDeleting(null)} />}
    </div>
  );
}
