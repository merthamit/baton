import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import { useT } from '../i18n/LanguageProvider';
import { CaseScreen } from './CaseScreen';
import { Questionnaires } from './Questionnaires';
import { answerCase, fetchStudySession, giveConsent, sendQuestionnaires, type StudySessionView } from './studyClient';

/**
 * The participant's whole session: consent → practice (never sent) → every case in order → SUS and NASA-TLX → thank you.
 * After a reload it continues at the next unanswered case; an answer, once saved, cannot be changed.
 */
export function Participant({ sessionId }: { sessionId: string }) {
  const { t, lang } = useT();
  const [view, setView] = useState<StudySessionView | null>(null);
  const [problem, setProblem] = useState<'gone' | 'error' | null>(null);
  const [practiceDone, setPracticeDone] = useState(false);
  const [consentError, setConsentError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setView(await fetchStudySession(sessionId, lang));
      setProblem(null);
    } catch (e) {
      setProblem(e instanceof ApiError && e.status === 404 ? 'gone' : 'error');
    }
  }, [sessionId, lang]);

  useEffect(() => {
    void load();
  }, [load]);

  // The page starts at the top for every new step, so the patient line is read first.
  const step = view ? `${view.status}-${view.consented}-${practiceDone}-${view.answered}` : '';
  useEffect(() => {
    document.querySelector('.study-main')?.scrollIntoView?.({ block: 'start' });
  }, [step]);

  if (problem === 'gone') {
    return <p className="study-end">{t.studyGone}</p>;
  }
  if (problem === 'error') {
    return (
      <div className="alert" role="alert">
        <p>{t.studyLoadError}</p>
        <button type="button" className="btn" onClick={() => void load()}>
          {t.retry}
        </button>
      </div>
    );
  }
  if (!view) {
    return <p className="muted">{t.studyLoading}</p>;
  }
  if (view.status === 'Withdrawn') {
    return <p className="study-end">{t.studyDeclined}</p>;
  }
  if (view.status === 'Completed') {
    return (
      <div className="study-end">
        <p>
          <strong>{t.studyThanks}</strong>
        </p>
        <p>{t.studyThanksNote}</p>
      </div>
    );
  }

  if (!view.consented) {
    const answer = async (agreed: boolean) => {
      setConsentError(null);
      try {
        await giveConsent(sessionId, agreed);
        setView({ ...view, consented: agreed, status: agreed ? view.status : 'Withdrawn' });
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) {
          await load();
        } else {
          setConsentError(t.studySaveError);
        }
      }
    };
    return (
      <article className="study-case">
        <section className="study-card">
          <h2>{t.studyConsentTitle}</h2>
          <p className="study-consent">{view.consent}</p>
          {consentError && (
            <p className="study-error" role="alert">
              {consentError}
            </p>
          )}
          <div className="study-actions">
            <button type="button" className="btn" onClick={() => void answer(false)}>
              {t.studyDecline}
            </button>
            <button type="button" className="btn primary" onClick={() => void answer(true)}>
              {t.studyAgree}
            </button>
          </div>
        </section>
      </article>
    );
  }

  if (view.answered === 0 && !practiceDone) {
    return (
      <CaseScreen
        key="practice"
        view={view.practice}
        glossary={view.glossary}
        heading={t.studyPracticeTitle}
        note={t.studyPracticeNote}
        nextLabel={t.studyPracticeDone}
        onSubmit={async () => {
          setPracticeDone(true);
          return null;
        }}
      />
    );
  }

  const trial = view.trials.find((x) => x.index === view.answered);
  if (trial) {
    return (
      <CaseScreen
        key={trial.index}
        view={trial.case}
        glossary={view.glossary}
        heading={t.studyProgress(trial.index + 1, view.total)}
        onSubmit={async (decision, confidence, rtMs) => {
          try {
            await answerCase(sessionId, { trialIndex: trial.index, decision, confidence, rtMs });
            setView({ ...view, answered: view.answered + 1 });
            return null;
          } catch (e) {
            if (e instanceof ApiError && e.status === 409) {
              await load(); // already saved (a second tab, a retried request): move on from the server's state
              return null;
            }
            return t.studySaveError;
          }
        }}
      />
    );
  }

  return (
    <Questionnaires
      sus={view.sus}
      tlx={view.tlx}
      onSubmit={async (sus, tlx) => {
        try {
          await sendQuestionnaires(sessionId, sus, tlx);
          setView({ ...view, status: 'Completed' });
          return null;
        } catch (e) {
          if (e instanceof ApiError && e.status === 409) {
            await load();
            return null;
          }
          return t.studySaveError;
        }
      }}
    />
  );
}
