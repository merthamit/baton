import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import { useT } from '../i18n/LanguageProvider';
import { CaseScreen } from './CaseScreen';
import { Closing } from './Closing';
import { clearDrafts, draftKey } from './draft';
import { Instructions } from './Instructions';
import { ProfileForm } from './ProfileForm';
import { Questionnaires } from './Questionnaires';
import { Scene } from './Scene';
import { CaseSquares, Split } from './Split';
import { motionAllowed } from './motion';
import { Syringe } from './Syringe';
import {
  answerCase,
  fetchStudySession,
  giveConsent,
  sendClosing,
  sendProfile,
  sendQuestionnaires,
  type StudyClosing,
  type StudyScreen,
  type StudySessionView,
} from './studyClient';

// Long enough to read the line, short enough for 24 times.
const recordedMs = 1300;

/**
 * The participant's whole session: consent → five questions → instructions → a practice case per kind of screen (never
 * sent) → every case in order → SUS and NASA-TLX → comparing the screens → thank you, with what was not said before.
 * After a reload it continues at the next unanswered case; an answer, once saved, cannot be changed.
 */
export function Participant({ sessionId, away, onOver }: { sessionId: string; away?: boolean; onOver?: (over: boolean) => void }) {
  const { t, lang } = useT();
  const [view, setView] = useState<StudySessionView | null>(null);
  const [problem, setProblem] = useState<'gone' | 'error' | null>(null);
  const [instructed, setInstructed] = useState(false);
  const [practiced, setPracticed] = useState(0);
  const [rested, setRested] = useState(false);
  const [recorded, setRecorded] = useState(false);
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

  // Over: finished, declined or deleted. Then there is nothing left to leave or delete here.
  const over = problem === 'gone' || (view !== null && view.status !== 'InProgress');
  useEffect(() => onOver?.(over), [over, onOver]);
  useEffect(() => {
    if (over) {
      clearDrafts(sessionId);
    }
  }, [over, sessionId]);

  // The page starts at the top for every new step, so the patient line is read first.
  const step = view ? [view.status, view.consented, view.profiled, instructed, practiced, view.answered, recorded, rested, view.questionnairesDone].join('-') : '';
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
        <Scene name="dawn" />
        <p>
          <strong>{t.studyThanks}</strong>
        </p>
        {view.debrief && <p className="study-debrief">{view.debrief}</p>}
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
        <Split title={t.studyConsentTitle} art={<Scene name="evening" />}>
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
        </Split>
      </article>
    );
  }

  // Saves a step and moves on. A 409 means it was already saved (a second tab, a retried request): go on from the server's state.
  const save = async (step: string, send: () => Promise<void>, change: Partial<StudySessionView>) => {
    try {
      await send();
      clearDrafts(sessionId, step);
      setView({ ...view, ...change });
      return null;
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        clearDrafts(sessionId, step);
        await load();
        return null;
      }
      return t.studySaveError;
    }
  };

  if (!view.profiled) {
    return <ProfileForm draft={draftKey(sessionId, 'profile')} onSubmit={(profile) => save('profile', () => sendProfile(sessionId, profile), { profiled: true })} />;
  }

  const screens: StudyScreen[] = ['News2'];
  if (view.practice.some((c) => c.concern)) {
    screens.push('Concern');
  }
  if (view.practice.some((c) => c.aiAlert)) {
    screens.push('Ai');
  }

  if (view.answered === 0 && !instructed) {
    return <Instructions withAi={screens.includes('Ai')} onDone={() => setInstructed(true)} />;
  }

  const practice = view.answered === 0 ? view.practice[practiced] : undefined;
  if (practice) {
    return (
      <CaseScreen
        key={`practice-${practiced}`}
        view={practice}
        away={away}
        glossary={view.glossary}
        heading={t.studyPracticeTitle(practiced + 1, view.practice.length)}
        note={t.studyPracticeNote}
        nextLabel={practiced + 1 < view.practice.length ? t.studyPracticeNext : t.studyPracticeDone}
        onSubmit={async () => {
          setPracticed(practiced + 1);
          return null;
        }}
      />
    );
  }

  // The next case is not mounted during the break, so its decision time starts only when the nurse goes on.
  if (view.answered === view.breakAfter && !rested) {
    return (
      <article className="study-case">
        <Split
          title={t.studyBreakTitle}
          art={
            <>
              <Scene name="tea" />
              <CaseSquares done={view.answered} total={view.total} breakAfter={view.breakAfter} />
            </>
          }
        >
          <p>{t.studyBreakText(view.answered, view.total)}</p>
          <p className="study-note">{t.studyBreakLater}</p>
          <div className="study-actions">
            <button type="button" className="btn confirm" onClick={() => setRested(true)}>
              {t.studyBreakDone}
            </button>
          </div>
        </Split>
      </article>
    );
  }

  // Between two cases, so it is in nobody's decision time: the next case is mounted, and timed, after it.
  if (recorded) {
    const done = view.answered + 1;
    return (
      <div className="study-recorded" role="status">
        <Syringe from={view.answered / view.total} to={done / view.total} />
        <p>
          <strong>{t.studyRecorded}</strong>
        </p>
        <CaseSquares done={done} total={view.total} breakAfter={view.breakAfter} />
      </div>
    );
  }

  const trial = view.trials.find((x) => x.index === view.answered);
  if (trial) {
    return (
      <CaseScreen
        key={trial.index}
        view={trial.case}
        away={away}
        draft={draftKey(sessionId, `case-${trial.index}`)}
        glossary={view.glossary}
        heading={t.studyProgress(trial.index + 1, view.total)}
        progress={<CaseSquares done={view.answered} total={view.total} breakAfter={view.breakAfter} />}
        onSubmit={async (answer) => {
          const problem = await save(`case-${trial.index}`, async () => {
            await answerCase(sessionId, { trialIndex: trial.index, ...answer });
            if (motionAllowed()) {
              setRecorded(true);
              await new Promise((done) => setTimeout(done, recordedMs));
            }
          }, { answered: view.answered + 1 });
          setRecorded(false);
          return problem;
        }}
      />
    );
  }

  if (!view.questionnairesDone) {
    return (
      <Questionnaires
        sus={view.sus}
        tlx={view.tlx}
        draft={draftKey(sessionId, 'questionnaires')}
        onSubmit={(sus, tlx) => save('questionnaires', () => sendQuestionnaires(sessionId, sus, tlx), { questionnairesDone: true })}
      />
    );
  }

  // The explanation at the end is given only for a completed session, so the finished session is fetched again.
  const finish = async (closing: StudyClosing) => {
    const problem = await save('closing', () => sendClosing(sessionId, closing), {});
    if (problem === null) {
      await load();
    }
    return problem;
  };
  return <Closing screens={screens} draft={draftKey(sessionId, 'closing')} onSubmit={finish} />;
}
