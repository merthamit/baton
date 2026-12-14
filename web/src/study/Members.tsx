import { useCallback, useEffect, useState } from 'react';
import { fieldworkTexts } from '../i18n/fieldwork';
import { useT } from '../i18n/LanguageProvider';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { fetchMembers, giveRole, removeMember, type Member, type MemberRole } from './studyClient';

const roles: MemberRole[] = ['Waiting', 'Viewer', 'Researcher'];

/** The admin's list of everybody who has registered: who may see what. */
export function Members({ onChanged }: { onChanged: () => Promise<void> }) {
  const { lang } = useT();
  const text = fieldworkTexts[lang];
  const [members, setMembers] = useState<Member[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [removing, setRemoving] = useState<Member | null>(null);

  const load = useCallback(
    () =>
      fetchMembers().then(
        (all) => {
          setMembers(all);
          setFailed(false);
        },
        () => setFailed(true),
      ),
    [],
  );
  useEffect(() => void load(), [load]);

  const change = async (step: Promise<void>) => {
    try {
      await step;
      await Promise.all([load(), onChanged()]);
    } catch {
      setFailed(true);
    }
  };

  return (
    <section className="study-card">
      <h2>{text.membersTitle}</h2>
      <p className="study-note">{text.membersNote}</p>
      <dl className="member-roles">
        {roles.map((role) => (
          <div key={role}>
            <dt>{text.roles[role]}</dt>
            <dd>{text.roleMeans[role]}</dd>
          </div>
        ))}
      </dl>
      {failed && (
        <p className="study-error" role="alert">
          {text.failed}
        </p>
      )}
      {members?.length === 0 && <p>{text.membersNone}</p>}
      {members && members.length > 0 && (
        <ul className="members">
          {members.map((m) => (
            <li key={m.id} data-waiting={m.role === 'Waiting' || undefined}>
              <div>
                <strong>{m.name}</strong>
                <small>{text.memberSince(new Date(m.askedAt).toLocaleDateString(lang === 'tr' ? 'tr-TR' : 'en-GB'))}</small>
              </div>
              <div className="seg" role="group" aria-label={text.roleOf(m.name)}>
                {roles.map((role) => (
                  <button key={role} type="button" aria-pressed={m.role === role} onClick={() => void change(giveRole(m.id, role))}>
                    {text.roles[role]}
                  </button>
                ))}
              </div>
              <button type="button" className="btn danger-outline" aria-label={text.memberRemoveName(m.name)} onClick={() => setRemoving(m)}>
                {text.memberRemove}
              </button>
            </li>
          ))}
        </ul>
      )}
      {removing && (
        <ConfirmDialog
          title={text.memberRemoveTitle(removing.name)}
          tone="danger"
          onConfirm={() => {
            setRemoving(null);
            void change(removeMember(removing.id));
          }}
          onCancel={() => setRemoving(null)}
        />
      )}
    </section>
  );
}
