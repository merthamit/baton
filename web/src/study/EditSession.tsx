import { useEffect, useId, useState, type ReactNode } from 'react';
import { fieldworkTexts } from '../i18n/fieldwork';
import { useT } from '../i18n/LanguageProvider';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { changeAnswer, decisions, editSession, experiences, fetchAnswers, refusalOf, roles, type AnswerLook, type StudyProfile, type StudySessionSummary } from './studyClient';

interface EditSessionProps {
  session: StudySessionSummary;
  onSaved: () => void;
  onCancel: () => void;
}

/**
 * Corrects what was typed wrong about a person: the code, the five first questions, a note; and, when the person asks, the
 * answer to a case. The decision given on the screen stays in the record and in the CSV.
 */
export function EditSession({ session, onSaved, onCancel }: EditSessionProps) {
  const { t, lang } = useT();
  const text = fieldworkTexts[lang];
  const id = useId();
  const [code, setCode] = useState(session.participant);
  const [note, setNote] = useState(session.note ?? '');
  const [profile, setProfile] = useState(session.profile);
  const [error, setError] = useState<string | null>(null);
  const [answers, setAnswers] = useState<AnswerLook[]>([]);
  const [changed, setChanged] = useState<Record<number, AnswerLook>>({});

  useEffect(() => {
    if (session.answered > 0) {
      fetchAnswers(session.id).then(setAnswers, () => setAnswers([]));
    }
  }, [session.id, session.answered]);

  const change = (a: AnswerLook, over: Partial<AnswerLook>) => setChanged((now) => ({ ...now, [a.index]: { ...(now[a.index] ?? a), ...over } }));

  const save = async () => {
    setError(null);
    try {
      await editSession(session.id, { code: code.trim(), note: note.trim(), profile });
      for (const a of Object.values(changed)) {
        await changeAnswer(session.id, a.index, { decision: a.decision, worry: a.worry, confidence: a.confidence });
      }
      onSaved();
    } catch (e) {
      const why = refusalOf(e);
      setError(why === 'bad-code' || why === 'code-taken' ? t.studyRefusal(`urn:baton:study:${why}`) : text.failed);
    }
  };

  const field = (name: string, label: string, control: (id: string) => ReactNode) => (
    <div className="edit-field">
      <label htmlFor={`${id}-${name}`}>{label}</label>
      {control(`${id}-${name}`)}
    </div>
  );
  const pick = <K extends keyof StudyProfile>(name: K, label: string, options: { value: StudyProfile[K]; label: string }[]) =>
    profile &&
    field(name, label, (fieldId) => (
      <select
        id={fieldId}
        className="study-input"
        value={options.findIndex((o) => o.value === profile[name])}
        onChange={(e) => setProfile({ ...profile, [name]: options[Number(e.target.value)]!.value })}
      >
        {options.map((o, i) => (
          <option key={o.label} value={i}>
            {o.label}
          </option>
        ))}
      </select>
    ));
  const yesNo = [
    { value: true, label: t.studyYes },
    { value: false, label: t.studyNo },
  ];

  return (
    <ConfirmDialog title={text.editTitle(session.participant)} confirmLabel={text.editSave} onConfirm={() => void save()} onCancel={onCancel}>
      {field('code', t.studyColCode, (fieldId) => (
        <input id={fieldId} className="study-input mono" value={code} maxLength={20} autoComplete="off" onChange={(e) => setCode(e.target.value)} />
      ))}
      <div className="edit-grid">
      {pick('role', t.studyRoleQ, roles.map((value) => ({ value, label: t.studyRoleName(value) })))}
      {pick('experience', t.studyExperienceQ, experiences.map((value) => ({ value, label: t.studyExperienceName(value) })))}
      {pick('news2Used', t.studyNews2UsedQ, yesNo)}
      {pick('aiAtWork', t.studyAiAtWorkQ, yesNo)}
      {pick('aiTrust', t.studyAiTrustQ, [1, 2, 3, 4, 5, 6, 7].map((value) => ({ value, label: value === 1 ? `1 · ${text.editTrustLow}` : value === 7 ? `7 · ${text.editTrustHigh}` : String(value) })))}
      </div>
      {field('note', text.editNote, (fieldId) => (
        <textarea id={fieldId} className="study-input" rows={2} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
      ))}
      {answers.length > 0 && (
        <details className="edit-answers">
          <summary>{text.editAnswers(answers.length)}</summary>
          <p className="study-note small">{text.editAnswersNote}</p>
          <table className="edit-answers-table">
            <thead>
              <tr>
                <th scope="col">{text.editCase}</th>
                <th scope="col">{text.editDecision}</th>
                <th scope="col">{text.editWorry}</th>
                <th scope="col">{text.editSure}</th>
              </tr>
            </thead>
            <tbody>
              {answers.map((given) => {
                const a = changed[given.index] ?? given;
                const label = `${text.editCase} ${given.index + 1} · ${given.caseId}`;
                return (
                  <tr key={given.index} data-changed={changed[given.index] ? true : undefined}>
                    <th scope="row">
                      <span className="mono">{given.index + 1}</span> <span className="muted small">{given.caseId} · {given.condition}</span>
                      {given.changedFrom && <small className="edit-was">{text.editWas(t.studyDecisionName(given.changedFrom))}</small>}
                    </th>
                    <td>
                      <select className="study-input" aria-label={`${label}: ${text.editDecision}`} value={a.decision} onChange={(e) => change(given, { decision: e.target.value as AnswerLook['decision'] })}>
                        {decisions.map((d) => (
                          <option key={d} value={d}>
                            {t.studyDecisionName(d)}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <select className="study-input" aria-label={`${label}: ${text.editWorry}`} value={a.worry} onChange={(e) => change(given, { worry: Number(e.target.value) })}>
                        {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                          <option key={n} value={n}>
                            {n}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <select className="study-input" aria-label={`${label}: ${text.editSure}`} value={a.confidence} onChange={(e) => change(given, { confidence: Number(e.target.value) })}>
                        {[1, 2, 3, 4, 5].map((n) => (
                          <option key={n} value={n}>
                            {n}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </details>
      )}
      {error && (
        <p className="study-error" role="alert">
          {error}
        </p>
      )}
    </ConfirmDialog>
  );
}
