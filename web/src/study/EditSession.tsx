import { useId, useState, type ReactNode } from 'react';
import { fieldworkTexts } from '../i18n/fieldwork';
import { useT } from '../i18n/LanguageProvider';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { editSession, experiences, refusalOf, roles, type StudyProfile, type StudySessionSummary } from './studyClient';

interface EditSessionProps {
  session: StudySessionSummary;
  onSaved: () => void;
  onCancel: () => void;
}

/** Corrects what was typed wrong about a person: the code, the five first questions, a note. Their decisions stay as given. */
export function EditSession({ session, onSaved, onCancel }: EditSessionProps) {
  const { t, lang } = useT();
  const text = fieldworkTexts[lang];
  const id = useId();
  const [code, setCode] = useState(session.participant);
  const [note, setNote] = useState(session.note ?? '');
  const [profile, setProfile] = useState(session.profile);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setError(null);
    try {
      await editSession(session.id, { code: code.trim(), note: note.trim(), profile });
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
      <p className="study-note small">{text.editKept}</p>
      {error && (
        <p className="study-error" role="alert">
          {error}
        </p>
      )}
    </ConfirmDialog>
  );
}
