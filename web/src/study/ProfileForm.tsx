import { useState } from 'react';
import { useT } from '../i18n/LanguageProvider';
import { Tablets } from './Blister';
import { useDraft } from './draft';
import { Choices, StepActions, useMissing } from './fields';
import { Split } from './Split';
import { experiences, roles, type StudyExperience, type StudyProfile, type StudyRole } from './studyClient';

const empty = {
  role: null as StudyRole | null,
  experience: null as StudyExperience | null,
  news2Used: null as boolean | null,
  aiAtWork: null as boolean | null,
  aiTrust: null as number | null,
};

/** Five questions after consent. Ward and exact age are left out: in a small group they could point to one person. */
export function ProfileForm({ draft, onSubmit }: { draft?: string; onSubmit: (profile: StudyProfile) => Promise<string | null> }) {
  const { t } = useT();
  const [{ role, experience, news2Used, aiAtWork, aiTrust }, change] = useDraft(draft, empty);
  const [error, setError] = useState<string | null>(null);
  const { form, mark, show } = useMissing();
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (role === null || experience === null || news2Used === null || aiAtWork === null || aiTrust === null) {
      setError(t.studyFillAll);
      show();
      return;
    }
    setSaving(true);
    setError(null);
    const problem = await onSubmit({ role, experience, news2Used, aiAtWork, aiTrust });
    setSaving(false);
    setError(problem);
  };

  const yesNo = [
    { value: true, label: t.studyYes },
    { value: false, label: t.studyNo },
  ];
  return (
    <article className="study-case" ref={form}>
      <Split title={t.studyProfileTitle} note={t.studyProfileIntro} art={<Tablets name="about" />}>
        <Choices question={t.studyRoleQ} columns={2} value={role} missing={mark(role !== null)} onChange={(value) => change({ role: value })} options={roles.map((value) => ({ value, label: t.studyRoleName(value) }))} />
        <Choices
          question={t.studyExperienceQ}
          columns={5}
          value={experience}
          missing={mark(experience !== null)}
          onChange={(value) => change({ experience: value })}
          options={experiences.map((value) => ({ value, label: t.studyExperienceName(value) }))}
        />
        <Choices question={t.studyNews2UsedQ} columns={2} value={news2Used} missing={mark(news2Used !== null)} onChange={(value) => change({ news2Used: value })} options={yesNo} />
        <Choices question={t.studyAiAtWorkQ} columns={2} value={aiAtWork} missing={mark(aiAtWork !== null)} onChange={(value) => change({ aiAtWork: value })} options={yesNo} />
        <Choices
          question={t.studyAiTrustQ}
          columns={7}
          value={aiTrust}
          missing={mark(aiTrust !== null)}
          onChange={(value) => change({ aiTrust: value })}
          options={[1, 2, 3, 4, 5, 6, 7].map((value) => ({ value, label: value }))}
          ends={t.studyAiTrustEnds}
        />
        <StepActions error={error} saving={saving} label={t.studyNext} onPress={() => void save()} />
      </Split>
    </article>
  );
}
