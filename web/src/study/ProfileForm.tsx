import { useState } from 'react';
import { useT } from '../i18n/LanguageProvider';
import { Choices, StepActions } from './fields';
import { experiences, roles, type StudyExperience, type StudyProfile, type StudyRole } from './studyClient';

/** Five questions after consent. Ward and exact age are left out: in a small group they could point to one person. */
export function ProfileForm({ onSubmit }: { onSubmit: (profile: StudyProfile) => Promise<string | null> }) {
  const { t } = useT();
  const [role, setRole] = useState<StudyRole | null>(null);
  const [experience, setExperience] = useState<StudyExperience | null>(null);
  const [news2Used, setNews2Used] = useState<boolean | null>(null);
  const [aiAtWork, setAiAtWork] = useState<boolean | null>(null);
  const [aiTrust, setAiTrust] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (role === null || experience === null || news2Used === null || aiAtWork === null || aiTrust === null) {
      setError(t.studyFillAll);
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
    <article className="study-case">
      <section className="study-card study-answer">
        <h2>{t.studyProfileTitle}</h2>
        <p className="study-note">{t.studyProfileIntro}</p>
        <Choices question={t.studyRoleQ} columns={2} value={role} onChange={setRole} options={roles.map((value) => ({ value, label: t.studyRoleName(value) }))} />
        <Choices
          question={t.studyExperienceQ}
          columns={5}
          value={experience}
          onChange={setExperience}
          options={experiences.map((value) => ({ value, label: t.studyExperienceName(value) }))}
        />
        <Choices question={t.studyNews2UsedQ} columns={2} value={news2Used} onChange={setNews2Used} options={yesNo} />
        <Choices question={t.studyAiAtWorkQ} columns={2} value={aiAtWork} onChange={setAiAtWork} options={yesNo} />
        <Choices
          question={t.studyAiTrustQ}
          columns={7}
          value={aiTrust}
          onChange={setAiTrust}
          options={[1, 2, 3, 4, 5, 6, 7].map((value) => ({ value, label: value }))}
          ends={t.studyAiTrustEnds}
        />
        <StepActions error={error} saving={saving} label={t.studyNext} onPress={() => void save()} />
      </section>
    </article>
  );
}
