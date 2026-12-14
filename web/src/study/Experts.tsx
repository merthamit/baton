import { useCallback, useEffect, useState } from 'react';
import { fieldworkTexts, type FieldworkText } from '../i18n/fieldwork';
import { useT } from '../i18n/LanguageProvider';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { FileButton } from './FileButton';
import { addExpertFile, applyExperts, decisions, expertFormUrl, fetchExperts, refusalOf, removeExpert, type ExpertCase, type ExpertSummary } from './studyClient';

const votesOf = (c: ExpertCase) => ({ CallDoctor: c.votes.callDoctor, IncreaseMonitoring: c.votes.increaseMonitoring, ContinueRoutine: c.votes.continueRoutine });

function CaseRow({ view, text }: { view: ExpertCase; text: FieldworkText }) {
  const { t } = useT();
  const votes = votesOf(view);
  return (
    <li className="expert-case">
      <div>
        <strong className="mono">{view.id}</strong>
        <span className="tag" data-kind={view.status}>
          {view.status === 'Agreed' ? text.agreed : view.status === 'Split' ? text.split : text.waiting}
        </span>
      </div>
      <p>
        {decisions
          .filter((d) => votes[d] > 0)
          .map((d) => `${t.studyDecisionName(d)}: ${votes[d]}`)
          .join(' · ')}
      </p>
      <p className="study-note small">
        {text.draftSays}: {t.studyDecisionName(view.draft)}
        {view.decision && ` · ${text.expertsSay}: ${t.studyDecisionName(view.decision)}`}
      </p>
      {view.open && <p className="small">{view.replacement ? text.replacedBy(view.replacement) : text.needsPerson}</p>}
    </li>
  );
}

/** Expert answers: send the form, load the files that come back, see the agreement, write the agreed answers into the case file. */
export function Experts({ booklets }: { booklets: number }) {
  const { t, lang } = useT();
  const text = fieldworkTexts[lang];
  const [summary, setSummary] = useState<ExpertSummary | null>(null);
  const [failed, setFailed] = useState(false);
  const [messages, setMessages] = useState<{ good: boolean; text: string }[]>([]);
  const [asking, setAsking] = useState<{ remove: string } | 'apply' | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setSummary(await fetchExperts());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => void load(), [load]);

  const why = (e: unknown) => text.refusals[refusalOf(e) ?? ''] ?? text.failed;

  const upload = async (files: File[]) => {
    setBusy(true);
    const results: typeof messages = [];
    let saved = 0;
    for (const file of files) {
      try {
        await addExpertFile(await file.text());
        saved++;
      } catch (e) {
        results.push({ good: false, text: text.uploadBad(file.name, why(e)) });
      }
    }
    setMessages(saved > 0 ? [{ good: true, text: text.uploaded(saved) }, ...results] : results);
    await load();
    setBusy(false);
  };

  const confirm = async () => {
    const step = asking;
    setAsking(null);
    setBusy(true);
    try {
      if (step === 'apply') {
        const done = await applyExperts();
        setMessages([{ good: true, text: text.applied(done.version, done.approved, done.open) }]);
      } else if (step) {
        await removeExpert(step.remove);
        setMessages([]);
      }
    } catch (e) {
      setMessages([{ good: false, text: why(e) }]);
    }
    await load();
    setBusy(false);
  };

  if (failed) {
    return (
      <div className="alert" role="alert">
        <p>{t.studyLoadError}</p>
        <button type="button" className="btn" onClick={() => void load()}>
          {t.retry}
        </button>
      </div>
    );
  }
  if (!summary) {
    return <p className="muted">{t.studyLoading}</p>;
  }

  const num = (n: number) => n.toLocaleString(lang === 'tr' ? 'tr-TR' : 'en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const { agreement } = summary;
  const attention = summary.cases.filter((c) => c.open || c.status === 'Split' || (c.decision !== null && c.decision !== c.draft));
  const notes = summary.cases.flatMap((c) => c.notes.map((n) => ({ ...n, id: c.id })));

  return (
    <>
      <section className="study-card">
        <h2>{text.expertsTitle}</h2>
        <p className="study-note">{text.expertsNote(summary.needed)}</p>
        <div className="button-row">
          <a className="btn primary" href={expertFormUrl()} download>
            {text.formAll}
          </a>
          {booklets > 1 &&
            Array.from({ length: booklets }, (_, i) => (
              <a key={i} className="btn" href={expertFormUrl(i + 1)} download>
                {text.formPart(i + 1)}
              </a>
            ))}
          <FileButton label={text.upload} accept=".json,application/json" multiple disabled={busy} onFiles={upload} />
        </div>
        <div aria-live="polite">
          {messages.map((m) => (
            <p key={m.text} className={m.good ? 'study-good' : 'study-error'}>
              {m.text}
            </p>
          ))}
        </div>
        {summary.locked && <p className="study-note">{text.locked}</p>}
      </section>

      {summary.people.length === 0 ? (
        <section className="study-card">
          <p>
            <strong>{text.noExperts}</strong>
          </p>
        </section>
      ) : (
        <>
          <dl className="tiles">
            <div>
              <dt>{text.agreed}</dt>
              <dd>
                {summary.agreed}
                <small> / {summary.total}</small>
              </dd>
            </div>
            <div>
              <dt>{text.split}</dt>
              <dd>{summary.split}</dd>
            </div>
            <div>
              <dt>{text.waiting}</dt>
              <dd>{summary.waiting}</dd>
            </div>
            <div className="wide">
              <dt>{text.kappa}</dt>
              <dd>
                {agreement?.kappa == null ? text.kappaNone : num(agreement.kappa)}
                {agreement?.low != null && agreement.high != null && (
                  <small>
                    {' '}
                    ({num(agreement.low)} – {num(agreement.high)})
                  </small>
                )}
              </dd>
              {agreement?.kappa != null && (
                <dd className="tile-note">
                  <strong>{text.kappaMeans(agreement.kappa)}.</strong> {text.kappaNote(agreement.cases, t.studyPercent(Math.round(100 * agreement.same)))}
                </dd>
              )}
            </div>
          </dl>

          <div className="study-pair">
            <section className="study-card">
              <h2>{text.expertsSay}</h2>
              <ul className="expert-people">
                {summary.people.map((p) => (
                  <li key={p.expert}>
                    <span>
                      <strong className="mono">{p.expert}</strong> {text.person(p.answers, p.years)}
                      {p.outdated > 0 && <small>{text.outdated(p.outdated)}</small>}
                    </span>
                    <button type="button" className="btn danger-outline" disabled={busy} onClick={() => setAsking({ remove: p.expert })}>
                      {text.remove}
                    </button>
                  </li>
                ))}
              </ul>
              <div className="study-actions">
                <button type="button" className="btn primary" disabled={busy || summary.locked || summary.agreed === 0} onClick={() => setAsking('apply')}>
                  {text.apply}
                </button>
              </div>
            </section>
            {notes.length > 0 && (
              <section className="study-card">
                <h2>{text.notes}</h2>
                <ul className="expert-notes">
                  {notes.map((n) => (
                    <li key={`${n.id}/${n.expert}`}>
                      <strong className="mono">
                        {n.id} · {n.expert}
                      </strong>
                      {n.needsWork && <span className="tag">{text.needsWork}</span>}
                      <p>{n.text}</p>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>

          {attention.length > 0 && (
            <section className="study-card">
              <h2>{text.attention}</h2>
              <p className="study-note">{text.attentionNote}</p>
              <ul className="expert-cases">
                {attention.map((c) => (
                  <CaseRow key={c.id} view={c} text={text} />
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      {asking && (
        <ConfirmDialog
          title={asking === 'apply' ? text.applyTitle : text.removeTitle(asking.remove)}
          tone={asking === 'apply' ? 'confirm' : 'danger'}
          onConfirm={() => void confirm()}
          onCancel={() => setAsking(null)}
        />
      )}
    </>
  );
}
