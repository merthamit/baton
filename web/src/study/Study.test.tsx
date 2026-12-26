import { describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LanguageProvider } from '../i18n/LanguageProvider';
import { renderIn } from '../test/render';
import { point } from '../fixtures';
import { CaseScreen } from './CaseScreen';
import { Participant } from './Participant';
import { Researcher } from './Researcher';
import { StudyApp } from './StudyApp';
import { Questionnaires } from './Questionnaires';
import { ProfileForm } from './ProfileForm';
import { Closing } from './Closing';
import type { CaseAnswer, CaseView, StudyOverview, StudySessionView } from './studyClient';

function respond(status: number, body?: unknown): Response {
  return body === undefined ? new Response(null, { status }) : new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

type Handler = (url: string, init?: RequestInit) => Response;

function route(routes: Record<string, Handler>) {
  // A key is "/path" (a prefix, any method; the longest wins) or "METHOD /path" (exact path and method, checked first).
  const fetchMock = vi.fn((url: string, init?: RequestInit) => {
    const path = url.split('?')[0];
    const exact = `${init?.method ?? 'GET'} ${path}`;
    const prefix = Object.keys(routes)
      .filter((k) => !k.includes(' ') && url.startsWith(k))
      .sort((a, b) => b.length - a.length)[0];
    const chosen = routes[exact] ? exact : prefix;
    return Promise.resolve(chosen ? routes[chosen]!(url, init) : respond(404, { title: 'Not found' }));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const plain: CaseView = {
  id: 'S01',
  patient: { age: 67, sex: 'F', story: 'Eight hours after a hip replacement.', details: [{ label: 'Medicines', text: 'Amlodipine 5 mg' }] },
  points: [point({ at: '2026-11-23T20:00:00+03:00', total: 1, risk: 'Low' }), point({ at: '2026-11-24T02:00:00+03:00', total: 7, risk: 'High' })],
  concern: null,
  aiAlert: null,
};
const withConcern: CaseView = { ...plain, id: 'S02', concern: { level: 3, reason: 'Pale, drain filling fast.', time: '01:30', by: 'Night nurse' } };
const withAi: CaseView = { ...plain, id: 'S03', aiAlert: { level: 'High', message: 'High risk of deterioration in the next 6 hours.' } };

const overview: StudyOverview = {
  studyId: 'baton-sample',
  version: 'sample-1',
  caseCount: 9,
  casesEach: 3,
  offersAi: true,
  sessions: [
    { id: 'old', participant: 'H01', joinCode: 'ABC234', conditionSet: 'AB', booklet: 1, startedAt: '2027-03-01T09:00:00Z', answered: 3, total: 3, status: 'Completed', begun: true, current: true, profile: null, note: null },
  ],
  conditions: null,
  target: 12,
  nextCodes: { ab: 'H02', abc: 'H03' },
  balance: { booklets: [{ booklet: 1, completed: 1, open: 0 }, { booklet: 2, completed: 0, open: 0 }], fewestAnswers: 0, mostAnswers: 1 },
  approved: 9,
  madeUp: false,
  backedUpAt: null,
  lost: null,
  joinAddresses: [],
  online: false, closed: false, role: 'Admin', waiting: 0, name: '',
};

const session = (overrides: Partial<StudySessionView> = {}): StudySessionView => ({
  sessionId: 's1',
  status: 'InProgress',
  consented: false,
  profiled: false,
  questionnairesDone: false,
  answered: 0,
  total: 2,
  consent: 'All patients are made up.',
  practice: [
    { ...plain, id: 'P1' },
    { ...withConcern, id: 'P2' },
  ],
  glossary: [],
  breakAfter: null,
  debrief: null,
  trials: [
    { index: 0, case: withConcern },
    { index: 1, case: plain },
  ],
  sus: Array.from({ length: 10 }, (_, i) => `Statement ${i + 1}`),
  tlx: ['mental', 'physical', 'temporal', 'performance', 'effort', 'frustration'].map((key) => ({ key, label: `Label ${key}`, low: 'Low', high: 'High' })),
  ...overrides,
});

// The parts of a case stand large for no time at all here, except where a test looks at that.
const hold = vi.hoisted(() => ({ ms: 0 }));
vi.mock('./motion', async (original) => ({
  ...(await original<typeof import('./motion')>()),
  get partMs() {
    return hold.ms;
  },
}));
/** Waits until every part of the case is in its place. */
/** The parts come one after another; a busy machine takes longer than the usual second. */
const allPlaced = () => waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument(), { timeout: 4000 });

describe('case screen', () => {
  it('shows NEWS2 from the engine and no cue in condition A', async () => {
    renderIn(<CaseScreen view={plain} heading="Case 1 of 12" onSubmit={async () => null} />);
    await allPlaced();

    expect(screen.getByText('67 years · woman')).toBeInTheDocument();
    expect(screen.getByLabelText('Latest NEWS2')).toHaveTextContent('7');
    expect(screen.getByLabelText('Latest NEWS2')).toHaveTextContent('High');
    expect(screen.queryByText('Previous nurse’s concern')).not.toBeInTheDocument();
    expect(screen.queryByText('AI alert')).not.toBeInTheDocument();
  });

  it('shows the colleague’s concern in words, with its time and who', async () => {
    renderIn(<CaseScreen view={withConcern} heading="Case 1 of 12" onSubmit={async () => null} />);

    await allPlaced();
    const cue = screen.getByRole('region', { name: 'Previous nurse’s concern' });
    expect(within(cue).getByText('Serious concern')).toBeInTheDocument();
    expect(within(cue).getByText('Pale, drain filling fast.')).toBeInTheDocument();
    expect(within(cue).getByText('01:30 · Night nurse')).toBeInTheDocument();
  });

  it('shows the AI alert with no warning of its own, so it is compared fairly with the concern', async () => {
    renderIn(<CaseScreen view={withAi} heading="Case 1 of 12" onSubmit={async () => null} />);

    await allPlaced();
    const cue = screen.getByRole('region', { name: 'AI alert' });
    expect(within(cue).getByText('High risk')).toBeInTheDocument();
    expect(within(cue).queryByText(/wrong/)).not.toBeInTheDocument();
  });

  it.each([
    ['NEWS2 and the patient', plain, []],
    ['the concern between them', withConcern, ['Previous nurse’s concern']],
    ['the AI alert between them', withAi, ['AI alert']],
  ])('shows %s large in turn for the same time, and measures the decision from then on', async (_, view, cue) => {
    hold.ms = 2500;
    vi.useFakeTimers();
    try {
      const onSubmit = vi.fn(async (_: CaseAnswer) => null);
      renderIn(<CaseScreen view={view} heading="Case 1 of 12" onSubmit={onSubmit} />);
      for (const name of ['Latest NEWS2', ...cue, 'The patient']) {
        expect(screen.getByRole('dialog')).toHaveAccessibleName(name);
        expect(screen.queryByRole('region', { name })).not.toBeInTheDocument();
        act(() => void vi.advanceTimersByTime(2499));
        expect(screen.getByRole('dialog')).toHaveAccessibleName(name);
        act(() => void vi.advanceTimersByTime(1));
        expect(screen.getByRole('region', { name })).toBeInTheDocument(); // in its place
      }
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

      act(() => void vi.advanceTimersByTime(4000));
      fireEvent.click(screen.getByRole('radio', { name: 'Call the doctor' }));
      fireEvent.click(screen.getByRole('radio', { name: '8' }));
      fireEvent.click(screen.getByRole('radio', { name: /Fairly sure/ }));
      await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Save and continue' })));
      const { rtMs } = onSubmit.mock.calls[0]![0];
      expect(rtMs).toBeGreaterThan(3900); // from the first frame with the whole case
      expect(rtMs).toBeLessThanOrEqual(4000);
    } finally {
      vi.useRealTimers();
      hold.ms = 0;
    }
  });

  it('fills the worry scale up to the chosen step, and only that scale', async () => {
    renderIn(<CaseScreen view={plain} heading="Case 1 of 12" onSubmit={async () => null} />);
    await allPlaced();

    await userEvent.click(screen.getByRole('radio', { name: '3' }));
    await userEvent.click(screen.getByRole('radio', { name: /Quite sure/ }));

    expect([...document.querySelectorAll('.choice[data-filled]')].map((x) => x.textContent)).toEqual(['0', '1', '2']);
  });

  it('asks for the decision, then the worry, then the confidence, and needs all three', async () => {
    const onSubmit = vi.fn(async (_: CaseAnswer) => null);
    renderIn(<CaseScreen view={plain} heading="Case 1 of 12" onSubmit={onSubmit} />);
    const next = screen.getByRole('button', { name: 'Save and continue' });
    expect(screen.getByRole('article').textContent).toMatch(/What do you do now\?.*How worried are you about this patient\?.*How sure are you\?/);

    await userEvent.click(screen.getByRole('radio', { name: 'Call the doctor' }));
    await userEvent.click(screen.getByRole('radio', { name: /Quite sure/ }));
    expect(next).toBeDisabled();
    await userEvent.click(screen.getByRole('radio', { name: '0' })); // not worried at all is an answer
    await userEvent.click(next);

    expect(onSubmit).toHaveBeenCalledTimes(1);
    const answer = onSubmit.mock.calls[0]![0];
    expect(answer).toMatchObject({ decision: 'CallDoctor', worry: 0, confidence: 4, firstDecision: 'CallDoctor' });
    expect(answer.rtMs).toBeGreaterThanOrEqual(0);
    expect(Number.isInteger(answer.rtMs)).toBe(true);
    expect(answer.firstRtMs).toBe(answer.rtMs);
  });

  it('keeps the first decision and its time when the nurse changes their mind', async () => {
    const onSubmit = vi.fn(async (_: CaseAnswer) => null);
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
    renderIn(<CaseScreen view={plain} heading="Case 1 of 12" onSubmit={onSubmit} />);
    await allPlaced();
    await new Promise((painted) => requestAnimationFrame(painted)); // the clock starts in the next frame

    now.mockReturnValue(3000);
    fireEvent.click(screen.getByRole('radio', { name: 'Continue as planned' }));
    now.mockReturnValue(9000);
    fireEvent.click(screen.getByRole('radio', { name: 'Call the doctor' }));
    fireEvent.click(screen.getByRole('radio', { name: '8' }));
    fireEvent.click(screen.getByRole('radio', { name: /Fairly sure/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
    now.mockRestore();

    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    const answer = onSubmit.mock.calls[0]![0];
    expect(answer).toMatchObject({ decision: 'CallDoctor', firstDecision: 'ContinueRoutine' });
    expect(answer.rtMs - answer.firstRtMs).toBe(6000);
  });

  it('keeps the choices and says so when saving fails', async () => {
    renderIn(<CaseScreen view={plain} heading="Case 1 of 12" onSubmit={async () => 'Could not save.'} />);
    await allPlaced();

    await userEvent.click(screen.getByRole('radio', { name: 'Measure more often' }));
    await userEvent.click(screen.getByRole('radio', { name: '5' }));
    await userEvent.click(screen.getByRole('radio', { name: /Fairly sure/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Save and continue' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not save.');
    expect(screen.getByRole('radio', { name: 'Measure more often' })).toBeChecked();
  });
});

describe('explained terms', () => {
  const view: CaseView = {
    ...plain,
    patient: {
      age: 59,
      sex: 'F',
      story: 'İdrar yolu enfeksiyonu, antibiyotiğin 2. günü.',
      details: [{ label: 'Geçmiş', text: 'KOAH alevlenmesi; idrar yolu enfeksiyonunun tedavisi sürüyor.' }],
    },
  };
  const glossary = [
    { term: 'KOAH', text: 'Uzun süreli akciğer hastalığı.' },
    { term: 'KOAH alevlenmesi', text: 'Belirtilerin artması.' },
    { term: 'İdrar yolu enfeksiyonu', text: 'Mesane veya böbrek iltihabı.' },
  ];

  it('opens the explanation on a press and closes it on the next', async () => {
    renderIn(<CaseScreen view={view} glossary={glossary} heading="Vaka 1" onSubmit={async () => null} />, 'tr');
    await allPlaced();
    const term = screen.getByRole('button', { name: 'İdrar yolu enfeksiyonu' });

    expect(term).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(term);
    expect(screen.getByText('Mesane veya böbrek iltihabı.')).toBeInTheDocument();
    expect(term).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(term);
    expect(screen.queryByText('Mesane veya böbrek iltihabı.')).not.toBeInTheDocument();
  });

  it('finds the longest term, and a term with a Turkish suffix in lower case', async () => {
    renderIn(<CaseScreen view={view} glossary={glossary} heading="Vaka 1" onSubmit={async () => null} />, 'tr');
    await allPlaced();

    expect(screen.getByRole('button', { name: 'idrar yolu enfeksiyonunun' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'KOAH' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'KOAH alevlenmesi' }));
    expect(screen.getByText('Belirtilerin artması.')).toBeInTheDocument();
  });

  it('closes on Escape', async () => {
    renderIn(<CaseScreen view={view} glossary={glossary} heading="Vaka 1" onSubmit={async () => null} />, 'tr');
    await allPlaced();
    await userEvent.click(screen.getByRole('button', { name: 'KOAH alevlenmesi' }));
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByText('Belirtilerin artması.')).not.toBeInTheDocument();
  });
});

describe('leaving the test', () => {
  const id = '0123456789abcdef0123456789abcdef';
  const path = `/api/study/sessions/${id}`;
  const start = (routes: Record<string, () => Response>) => {
    window.history.replaceState(null, '', `/study?session=${id}`);
    const at = { consented: true, profiled: true, answered: 1 };
    const fetched = route({ '/api/study': () => respond(200, overview), [path]: () => respond(200, session(at)), ...routes });
    renderIn(<StudyApp />);
    return fetched;
  };

  it('keeps the case and its choices while the participant is out, then goes home', async () => {
    start({});
    await userEvent.click(await screen.findByRole('radio', { name: 'Call the doctor' }));
    await userEvent.click(screen.getByRole('button', { name: 'Leave the test' }));

    expect(screen.getByText('You left the test')).toBeInTheDocument();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument(); // hidden
    await userEvent.click(screen.getByRole('button', { name: 'Back to the test' }));
    expect(screen.getByRole('radio', { name: 'Call the doctor' })).toBeChecked();

    await userEvent.click(screen.getByRole('button', { name: 'Leave the test' }));
    await userEvent.click(screen.getByRole('button', { name: 'Home' }));
    expect(await screen.findByRole('button', { name: 'Try it myself' })).toBeInTheDocument();
    expect(window.location.search).toBe('');
  });

  it('deletes the test only after the question is confirmed', async () => {
    const deleted = vi.fn(() => respond(204));
    start({ [`DELETE ${path}`]: deleted });
    await userEvent.click(await screen.findByRole('button', { name: 'Delete the test' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(deleted).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Delete the test' }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(await screen.findByText('Your test is deleted')).toBeInTheDocument();
    expect(deleted).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Leave the test' })).not.toBeInTheDocument();
  });

  it('says so when deleting fails, and the test goes on', async () => {
    start({ [`DELETE ${path}`]: () => respond(500) });
    await userEvent.click(await screen.findByRole('button', { name: 'Delete the test' }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('could not be deleted');
    expect(screen.getByRole('radio', { name: 'Call the doctor' })).toBeInTheDocument();
  });

  it('does not count the time spent outside as decision time', async () => {
    const onSubmit = vi.fn(async (_: CaseAnswer) => null);
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
    const at = (away: boolean) => <CaseScreen view={plain} heading="Case 1 of 12" away={away} onSubmit={onSubmit} />;
    const page = renderIn(at(false));
    await allPlaced();
    await new Promise((painted) => requestAnimationFrame(painted)); // the clock starts in the next frame
    now.mockReturnValue(3000);
    page.rerender(<LanguageProvider>{at(true)}</LanguageProvider>);
    now.mockReturnValue(63000);
    page.rerender(<LanguageProvider>{at(false)}</LanguageProvider>);
    now.mockReturnValue(65000);
    fireEvent.click(screen.getByRole('radio', { name: 'Call the doctor' }));
    fireEvent.click(screen.getByRole('radio', { name: '8' }));
    fireEvent.click(screen.getByRole('radio', { name: /Fairly sure/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
    now.mockRestore();

    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0]![0].rtMs).toBe(4000); // 2 s before and 2 s after the minute outside
  });
});

describe('participant flow', () => {
  const answerCaseOnScreen = async (decision: string, worry: string, sure: RegExp, next: string) => {
    await allPlaced();
    await userEvent.click(screen.getByRole('radio', { name: decision }));
    await userEvent.click(screen.getByRole('radio', { name: worry }));
    await userEvent.click(screen.getByRole('radio', { name: sure }));
    await userEvent.click(screen.getByRole('button', { name: next }));
  };

  it('says so and asks nothing when the cases changed under a started session', async () => {
    route({ '/api/study/sessions/s1': () => respond(200, session({ consented: true, profiled: true, answered: 1, stopped: true })) });
    renderIn(<Participant sessionId="s1" />);
    expect(await screen.findByText(/The cases of this study have changed/)).toBeInTheDocument();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  });

  it('goes from consent through the five questions, the instructions and both practices to the first case', async () => {
    const posts: string[] = [];
    let view = session();
    const post = (name: string, change: Partial<StudySessionView>): Handler => (_, init) => {
      posts.push(`${name} ${String(init?.body)}`);
      view = { ...view, ...change };
      return respond(204);
    };
    route({
      '/api/study/sessions/s1/consent': post('consent', { consented: true }),
      '/api/study/sessions/s1/profile': post('profile', { profiled: true }),
      '/api/study/sessions/s1/answers': post('answer', { answered: 1 }),
      '/api/study/sessions/s1': () => respond(200, view),
    });
    renderIn(<Participant sessionId="s1" />);

    expect(await screen.findByText('All patients are made up.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'I agree to take part' }));

    expect(await screen.findByRole('heading', { name: 'About you' })).toBeInTheDocument();
    for (const name of ['Nurse', '3–5 years', '4']) {
      await userEvent.click(screen.getByRole('radio', { name }));
    }
    const yes = screen.getAllByRole('radio', { name: 'Yes' });
    await userEvent.click(yes[0]!);
    await userEvent.click(screen.getAllByRole('radio', { name: 'No' })[1]!);
    await userEvent.click(screen.getByRole('button', { name: 'Save and continue' }));

    expect(await screen.findByRole('heading', { name: 'How it works' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Go to practice' }));

    expect(await screen.findByRole('heading', { name: 'Practice 1 of 2' })).toBeInTheDocument();
    expect(screen.getByText('This one is for practice: it is not recorded.')).toBeInTheDocument();
    await answerCaseOnScreen('Continue as planned', '1', /Completely sure/, 'Next practice');
    expect(await screen.findByRole('heading', { name: 'Practice 2 of 2' })).toBeInTheDocument();
    await allPlaced();
    expect(screen.getByRole('region', { name: 'Previous nurse’s concern' })).toBeInTheDocument();
    await answerCaseOnScreen('Continue as planned', '1', /Completely sure/, 'Start the cases');
    expect(posts).toEqual(['consent {"agreed":true}', 'profile {"role":"Nurse","experience":"From3To5","news2Used":true,"aiAtWork":false,"aiTrust":4}']); // practice is never sent

    expect(await screen.findByRole('heading', { name: 'Case 1 of 2' })).toBeInTheDocument();
    await allPlaced();
    await answerCaseOnScreen('Call the doctor', '9', /Slightly sure/, 'Save and continue');

    expect(await screen.findByRole('heading', { name: 'Case 2 of 2' })).toBeInTheDocument();
    expect(posts[2]).toMatch(/^answer \{"trialIndex":0,"decision":"CallDoctor","worry":9,"confidence":2,"rtMs":\d+,"firstDecision":"CallDoctor","firstRtMs":\d+,"infoOpens":0,"infoMs":0\}$/);
  });

  it('the instructions say both cues can be wrong, and mention the AI only to those who will see it', async () => {
    route({ '/api/study/sessions/s1': () => respond(200, session({ consented: true, profiled: true })) });
    const first = renderIn(<Participant sessionId="s1" />);
    expect(await screen.findByText(/A colleague’s concern can be wrong/)).toBeInTheDocument();
    expect(screen.getByText(/no more than 5 minutes on a case/)).toBeInTheDocument();
    expect(screen.queryByText(/AI/)).not.toBeInTheDocument();
    first.unmount();

    const view = session({ consented: true, profiled: true });
    route({ '/api/study/sessions/s1': () => respond(200, { ...view, practice: [...view.practice, { ...withAi, id: 'P3' }] }) });
    renderIn(<Participant sessionId="s1" />);
    expect(await screen.findByText(/Both the concern and the AI alert can be wrong/)).toBeInTheDocument();
  });

  it('says the decision is recorded between two cases, before the next one is on screen', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
    route({
      '/api/study/sessions/s1': () => respond(200, session({ consented: true, profiled: true, answered: 1 })),
      '/api/study/sessions/s1/answers': () => respond(204),
    });
    renderIn(<Participant sessionId="s1" />);
    await screen.findByRole('heading', { name: 'Case 2 of 2' });
    await answerCaseOnScreen('Call the doctor', '9', /Slightly sure/, 'Save and continue');

    expect(await screen.findByText('Your decision is recorded')).toBeInTheDocument();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument(); // no case, so no time is running
    await waitFor(() => expect(screen.queryByText('Your decision is recorded')).not.toBeInTheDocument(), { timeout: 3000 });
    vi.unstubAllGlobals();
  });

  it('offers a rest halfway; the next case is not on screen, and not timed, until the nurse goes on', async () => {
    route({ '/api/study/sessions/s1': () => respond(200, session({ consented: true, profiled: true, answered: 1, breakAfter: 1 })) });
    renderIn(<Participant sessionId="s1" />);

    expect(await screen.findByRole('heading', { name: 'Time for a break' })).toBeInTheDocument();
    expect(screen.getByText(/You have finished 1 of 2 cases/)).toBeInTheDocument();
    expect(screen.queryByText('What do you do now?')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'I am ready, go on' }));
    expect(await screen.findByRole('heading', { name: 'Case 2 of 2' })).toBeInTheDocument();
  });

  it('shows the break only halfway, not on a later return', async () => {
    const trials = [0, 1, 2, 3].map((index) => ({ index, case: plain }));
    route({ '/api/study/sessions/s1': () => respond(200, session({ consented: true, profiled: true, answered: 3, total: 4, trials, breakAfter: 2 })) });
    renderIn(<Participant sessionId="s1" />);

    expect(await screen.findByRole('heading', { name: 'Case 4 of 4' })).toBeInTheDocument();
  });

  it('after the questionnaires asks to compare the screens, then thanks and says what was not said before', async () => {
    const posts: string[] = [];
    let view = session({ consented: true, profiled: true, answered: 2, questionnairesDone: true });
    route({
      '/api/study/sessions/s1/closing': (_, init) => {
        posts.push(String(init?.body));
        view = { ...view, status: 'Completed', debrief: 'Some alerts were wrong on purpose.' };
        return respond(204);
      },
      '/api/study/sessions/s1': () => respond(200, view),
    });
    renderIn(<Participant sessionId="s1" />);

    expect(await screen.findByRole('heading', { name: 'Comparing the screens' })).toBeInTheDocument();
    for (const group of screen.getAllByRole('group', { name: /^Which screen/ })) {
      await userEvent.click(within(group).getByRole('button', { name: /colleague’s concern/ }));
    }
    fireEvent.change(screen.getByRole('slider'), { target: { value: '60' } });
    await userEvent.type(screen.getByLabelText(/How did you use this information when you decided/), 'Read it last');
    await userEvent.click(screen.getByRole('button', { name: 'Finish' }));

    expect(await screen.findByText('Thank you. You have finished.')).toBeInTheDocument();
    expect(screen.getByText('Some alerts were wrong on purpose.')).toBeInTheDocument();
    const order = '["Concern","News2"]';
    expect(posts).toEqual([`{"useful":${order},"fastest":${order},"preferred":${order},"concernRight":60,"aiRight":null,"howUsed":"Read it last","comments":null}`]);
  });

  it('after a reload picks up at the next unanswered case without practice', async () => {
    route({ '/api/study/sessions/s1': () => respond(200, session({ consented: true, profiled: true, answered: 1 })) });
    renderIn(<Participant sessionId="s1" />);

    expect(await screen.findByRole('heading', { name: 'Case 2 of 2' })).toBeInTheDocument();
  });

  it('declining consent ends politely', async () => {
    let view = session();
    route({
      '/api/study/sessions/s1/consent': () => {
        view = session({ status: 'Withdrawn' });
        return respond(204);
      },
      '/api/study/sessions/s1': () => respond(200, view),
    });
    renderIn(<Participant sessionId="s1" />);

    await userEvent.click(await screen.findByRole('button', { name: 'I do not agree' }));

    expect(await screen.findByText('Thank you. You chose not to take part; no answers were recorded.')).toBeInTheDocument();
  });

  it('a finished session shows only the thank-you', async () => {
    route({ '/api/study/sessions/s1': () => respond(200, session({ consented: true, answered: 2, status: 'Completed' })) });
    renderIn(<Participant sessionId="s1" />);

    expect(await screen.findByText('Thank you. You have finished.')).toBeInTheDocument();
  });
});

describe('profile form', () => {
  it('needs all five answers and never asks for the ward or the exact age', async () => {
    const onSubmit = vi.fn(async () => null);
    renderIn(<ProfileForm onSubmit={onSubmit} />);

    expect(screen.getAllByRole('radiogroup')).toHaveLength(5);
    await userEvent.click(screen.getByRole('radio', { name: 'Nursing student' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Some questions are still empty.');
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe('closing page', () => {
  it('ranks three screens in the order they are pressed; a second press takes it back', async () => {
    const onSubmit = vi.fn(async () => null);
    renderIn(<Closing screens={['News2', 'Concern', 'Ai']} onSubmit={onSubmit} />);
    const group = screen.getByRole('group', { name: 'Which screen was the most useful?' });
    const press = (name: RegExp) => userEvent.click(within(group).getByRole('button', { name }));

    await press(/AI alert/);
    await press(/NEWS2 only/);
    expect(within(group).getByRole('button', { name: /colleague’s concern/ })).toHaveAttribute('aria-pressed', 'false');
    await press(/colleague’s concern/); // pressing all three in order must not start over
    expect(within(group).getByRole('button', { name: /AI alert/ })).toHaveTextContent('1');
    expect(within(group).getByRole('button', { name: /colleague’s concern/ })).toHaveTextContent('3');
    await press(/NEWS2 only/); // a press on a full ranking starts over
    expect(within(group).getByRole('button', { name: /NEWS2 only/ })).toHaveTextContent('1');
    expect(within(group).getByRole('button', { name: /AI alert/ })).toHaveAttribute('aria-pressed', 'false');
    await press(/NEWS2 only/);
    expect(within(group).getByRole('button', { name: /NEWS2 only/ })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getAllByRole('slider')).toHaveLength(2); // both cues were seen

    await userEvent.click(screen.getByRole('button', { name: 'Finish' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Some questions are still empty.');
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe('questionnaires', () => {
  it('needs every SUS answer and every slider moved before finishing', async () => {
    const onSubmit = vi.fn(async () => null);
    renderIn(<Questionnaires sus={session().sus} tlx={session().tlx} onSubmit={onSubmit} />);

    await userEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Some questions are still empty.');
    expect(onSubmit).not.toHaveBeenCalled();

    for (let i = 1; i <= 10; i++) {
      const item = screen.getByRole('radiogroup', { name: `${i}. Statement ${i}` });
      await userEvent.click(within(item).getByRole('radio', { name: i % 2 ? 'Agree' : 'Disagree' }));
    }
    for (const slider of screen.getAllByRole('slider')) {
      fireEvent.change(slider, { target: { value: '55' } });
    }
    await userEvent.click(screen.getByRole('button', { name: 'Save and continue' }));

    expect(onSubmit).toHaveBeenCalledWith([4, 2, 4, 2, 4, 2, 4, 2, 4, 2], { mental: 55, physical: 55, temporal: 55, performance: 55, effort: 55, frustration: 55 });
  });
});

describe('questionnaires in Turkish', () => {
  it('labels only the ends of the usability scale, as published, and says what the system is', () => {
    renderIn(<Questionnaires sus={session().sus} tlx={session().tlx} onSubmit={async () => null} />, 'tr');

    const first = screen.getByRole('radiogroup', { name: '1. Statement 1' });
    expect(within(first).getAllByRole('radio').map((r) => r.closest('label')!.textContent)).toEqual([
      '1 = Hiç katılmıyorum', '2', '3', '4', '5 = Tamamen katılıyorum',
    ]);
    expect(screen.getByText(/Sistem: bu testte kullandığınız ekranlar/)).toBeInTheDocument();
  });
});

describe('questionnaire sliders', () => {
  it('a slider pressed where it already stands (50) counts as answered', async () => {
    const onSubmit = vi.fn(async () => null);
    renderIn(<Questionnaires sus={session().sus} tlx={session().tlx} onSubmit={onSubmit} />);
    for (let i = 1; i <= 10; i++) {
      await userEvent.click(within(screen.getByRole('radiogroup', { name: `${i}. Statement ${i}` })).getByRole('radio', { name: 'Neither' }));
    }

    for (const slider of screen.getAllByRole('slider')) {
      fireEvent.pointerUp(slider);
    }
    await userEvent.click(screen.getByRole('button', { name: 'Save and continue' }));

    expect(onSubmit).toHaveBeenCalledWith([3, 3, 3, 3, 3, 3, 3, 3, 3, 3], { mental: 50, physical: 50, temporal: 50, performance: 50, effort: 50, frustration: 50 });
  });
});

describe('researcher screen', () => {
  it('opens a trial with the next free code, and offers nothing else there', async () => {
    const posts: string[] = [];
    route({
      'POST /api/study/sessions': (_, init) => {
        posts.push(String(init?.body));
        return respond(201, { sessionId: 'new1' });
      },
      '/api/study': () => respond(200, overview),
    });
    const onOpen = vi.fn();
    renderIn(<Researcher onOpen={onOpen} />);

    expect(await screen.findByText(/Case file baton-sample · version sample-1 · 9 cases/)).toBeInTheDocument();
    expect(screen.getByText(/: 3 cases with a break/)).toBeInTheDocument(); // one booklet, not the whole file
    expect(screen.getByRole('row', { name: /H01/ })).toHaveTextContent('Completed');
    expect(screen.getByText(/opens with the code H03/)).toBeInTheDocument(); // the next free code of these screens
    expect(screen.queryByRole('button', { name: 'Start session' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'A + B' }));
    expect(screen.getByText(/opens with the code H02/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try it myself' }));

    await waitFor(() => expect(onOpen).toHaveBeenCalledWith('new1'));
    expect(posts).toEqual(['{"participant":"H02","conditions":["A","B"]}']);
  });

  it('explains a code already in use', async () => {
    route({
      'POST /api/study/sessions': () => respond(409, { title: 'Study step refused', type: 'urn:baton:study:code-taken' }),
      '/api/study': () => respond(200, overview),
    });
    renderIn(<Researcher onOpen={() => {}} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Try it myself' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('This code is already used.');
  });

  const emptyReport = {
    completed: 0, inProgress: 1, withdrawn: 0, plan: { participants: 48, power: [{ participants: 48, rightCue: 84, wrongCue: 91 }] }, screens: [],
    sus: null, tlx: null, concernSeemedRight: null, aiSeemedRight: null, nurses: 0, students: 0, usedNews2: 0, usedAi: 0, aiTrust: null,
    people: [], stretches: [], reliance: [], blanks: { people: 0, unfinished: 0, cases: 0, answered: 0, unanswered: 0, byScreen: {} }, canAnalyse: true, madeUp: false,
  };
  const counted = { medianSeconds: 41.5, meanWorry: 5, meanConfidence: 3.5, mostUseful: 1, fastest: 0, preferred: 1 };

  it('shows the results in the report tab, right and wrong cues apart', async () => {
    const full = {
      ...emptyReport, completed: 2, sus: 72.5, nurses: 2,
      screens: [
        { ...counted, condition: 'A', answers: 16, correct: 8, rightCueAnswers: 0, rightCueCorrect: 0, wrongCueAnswers: 0, wrongCueCorrect: 0, wrongCueFollowed: 0 },
        { ...counted, condition: 'B', answers: 16, correct: 10, rightCueAnswers: 8, rightCueCorrect: 8, wrongCueAnswers: 8, wrongCueCorrect: 2, wrongCueFollowed: 4 },
      ],
      reliance: [{ condition: 'B', wrong: 8, wrongFollowed: 4, wrongOnA: 10, wrongOnAChosen: 1, right: 8, rightRejected: 0, rightOnA: 6, rightOnANotChosen: 3 }],
      blanks: { people: 3, unfinished: 1, cases: 12, answered: 9, unanswered: 3, byScreen: { a: 1, b: 2 } },
    };
    route({ '/api/study': () => respond(200, overview), '/api/study/report': () => respond(200, full) });
    renderIn(<Researcher onOpen={() => {}} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Report' }));

    const section = (await screen.findByRole('heading', { name: 'Correct decisions' })).closest('section')!;
    expect(within(section).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'NEWS2 only50%8 / 16',
      'NEWS2 and a colleague’s concernwhen the cue was right100%8 / 8',
      'NEWS2 and a colleague’s concernwhen the cue was wrong25%2 / 8',
    ]);
    const reliance = screen.getByRole('table', { name: 'NEWS2 and a colleague’s concern' });
    expect(within(reliance).getAllByRole('cell').slice(1).map((c) => c.textContent)).toEqual(['50% 4 / 8', '10% 1 / 10', '0% 0 / 8', '50% 3 / 6']);
    const blanks = screen.getByRole('heading', { name: 'Blank and unfinished answers' }).closest('section')!;
    expect(blanks).toHaveTextContent('Cases not answered3NEWS2 only: 1 · NEWS2 and a colleague’s concern: 2');
    expect(screen.getByText('72.5 / 100')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try it myself' })).not.toBeInTheDocument();
  });

  const tally = (condition: string, correct: number) => ({ condition, answers: 8, correct });
  const withPeople = (completed: number) => ({
    ...emptyReport, completed,
    screens: ['A', 'B'].map((condition) => (
      { ...counted, condition, answers: 8 * completed, correct: 8, rightCueAnswers: 4, rightCueCorrect: 4, wrongCueAnswers: 4, wrongCueCorrect: 1, wrongCueFollowed: 1 }
    )),
    people: [
      { participant: 'H01', finishedAt: '2026-12-01T08:00:00Z', screens: [tally('A', 2), tally('B', 4)] },
      { participant: 'H02', finishedAt: '2026-12-02T08:00:00Z', screens: [tally('A', 6), tally('B', 8)] },
    ],
    stretches: [{ from: 1, to: 4, screens: [tally('A', 4)] }, { from: 5, to: 8, screens: [tally('A', 2), tally('B', 8)] }],
  });

  it('draws the share so far as participants are added, newest participant first in the table', async () => {
    route({ '/api/study': () => respond(200, overview), '/api/study/report': () => respond(200, withPeople(2)) });
    renderIn(<Researcher onOpen={() => {}} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Report' }));

    const chart = await screen.findByRole('img', { name: 'As participants are added' });
    const section = chart.closest('section')!;
    const legend = () => within(section).getAllByRole('listitem').map((li) => li.textContent);
    expect(legend()).toEqual(['NEWS2 only50%', 'NEWS2 and a colleague’s concern75%']); // 8 of 16, 12 of 16

    act(() => chart.focus());
    await userEvent.keyboard('{ArrowLeft}');
    expect(legend()).toEqual(['NEWS2 only25%', 'NEWS2 and a colleague’s concern50%']); // the first participant alone

    const rows = within(screen.getByRole('heading', { name: 'Correct decisions by participant' }).closest('section')!).getAllByRole('row');
    expect(rows.slice(1).map((r) => r.textContent)).toEqual(['H02newest6 / 88 / 8', 'H012 / 84 / 8']);
  });

  const tested = {
    test: 'main', label: 'primary', part: 'right', contrast: 'B|A', effect: 'odds_ratio', estimate: 2.5, ciLow: 1.2, ciHigh: 5,
    statistic: 'z = 2.50', p: 0.012, pHolm: 0.024, people: 12, answers: 288, sd: null, computed: true, reason: '', detail: '',
  };
  const openAnalysis = async (tests: object[], report = {}) => {
    route({
      '/api/study': () => respond(200, overview),
      '/api/study/report': () => respond(200, { ...withPeople(6), ...report }),
      '/api/study/analysis': () => respond(200, { participants: 6, ranAt: '2026-12-02T09:00:00Z', tests, checks: [] }),
    });
    renderIn(<Researcher onOpen={() => {}} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Report' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Run the analysis' }));
  };
  const rowsOf = async (question: string) =>
    within((await screen.findByRole('heading', { name: question })).closest('article')!).getAllByRole('row').slice(1).map((r) => r.textContent);

  it('asks for the analysis again when an answer was corrected after it ran', async () => {
    await openAnalysis([tested], { answersChangedAt: '2026-12-02T10:00:00Z' });
    expect(await screen.findByText(/was corrected after this analysis/)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Run it again' })).toHaveLength(2);
  });

  it('says nothing when the correction came before the analysis', async () => {
    await openAnalysis([tested], { answersChangedAt: '2026-12-02T08:00:00Z' });
    await screen.findByRole('button', { name: 'Run it again' });
    expect(screen.queryByText(/was corrected after this analysis/)).not.toBeInTheDocument();
  });

  it('runs every test on request and says what each comparison means', async () => {
    await openAnalysis([
      tested,
      { ...tested, part: 'wrong', estimate: 0.5, ciLow: 0.26, ciHigh: 0.97, p: 0.04, pHolm: 0.08, statistic: '' },
      { ...tested, test: 'decision', label: 'robustness', contrast: 'overall', part: 'overall', effect: 'overall', estimate: null, ciLow: null, ciHigh: null, p: 0.2, pHolm: 0.2, statistic: 'chi2(2) = 3.2' },
      { ...tested, test: 'decision', label: 'robustness', contrast: 'B-correct|A', part: '' },
      { ...tested, test: 'ranking', label: 'secondary', part: 'useful', contrast: 'C|A', effect: 'ranks', estimate: -1, ciLow: -1.5, ciHigh: -0.00001, p: 0.0001, pHolm: 0.0003, statistic: '' },
    ]);

    expect(await rowsOf('Does a cue change correct decisions?')).toEqual([
      'concern ↔ NEWS2 onlyCases with a right cueOR 2.50 (1.20 – 5.00)z = 2.500.0120.024Correct decisions were more frequent.',
      'concern ↔ NEWS2 onlyCases with a wrong cueOR 0.50 (0.26 – 0.97)0.0400.080Unclear. It does not mean there is no difference.', // the corrected p decides
    ]);
    expect(await rowsOf('With all cases taken together?')).toEqual([
      'All screens together–chi2(2) = 3.20.2000.200Unclear. It does not mean there is no difference.',
      'right concern ↔ NEWS2 onlyOR 2.50 (1.20 – 5.00)z = 2.500.0120.024Correct decisions were more frequent.',
    ]);
    expect(await rowsOf('Which screen did people put first?')).toEqual(['AI alert ↔ NEWS2 onlyMost useful-1.0 ranks (-1.5 – 0.0)< 0.001< 0.001It was placed higher.']);
    expect(screen.getByText('More correct decisions').closest('li')).toHaveTextContent('when the cue was right');
    expect(screen.getByText('No clear difference').closest('li')).toHaveTextContent('when the cue was wrong');
    expect(screen.getByText(/6 of the planned 48 people/)).toBeInTheDocument();
    expect(screen.getByText(/plan is a draft/)).toBeInTheDocument();
  });

  it('says why a test was not computed and still shows the others', async () => {
    const failed = { ...tested, part: '', contrast: '', effect: '', estimate: null, ciLow: null, ciHigh: null, p: null, pHolm: null, people: null, answers: null, computed: false };
    await openAnalysis([
      { ...failed, reason: 'few_people', detail: '2 of 6' },
      { ...failed, test: 'worry', label: 'secondary', reason: 'no_package', detail: 'glmmTMB' },
      { ...failed, test: 'cues', label: 'secondary', reason: 'no_ai' },
      { ...tested, test: 'forms', label: 'described', part: '', contrast: 'sus_score', effect: 'mean', estimate: 72.5, ciLow: null, ciHigh: null, statistic: '', p: null, pHolm: null, people: 2, answers: null, sd: 3.5 },
    ]);

    expect(await screen.findByText('Not computed: at least 6 people must finish first.')).toBeInTheDocument();
    expect(screen.getByText('Not computed: an R package is not installed. (glmmTMB)')).toBeInTheDocument();
    expect(screen.getByText('Not needed: this study does not have both cues.')).toBeInTheDocument();
    expect(await rowsOf('Ease of use (SUS) and workload (NASA-TLX)')).toEqual(['SUS (0–100, higher is better)72.5SD 3.5']);
  });

  it('marks invented sessions on the report and on the analysis', async () => {
    await openAnalysis([tested], { madeUp: true });
    await screen.findByRole('heading', { name: 'Does a cue change correct decisions?' });
    expect(screen.getAllByText(/Made-up data/)).toHaveLength(2);
  });

  it('explains the study to somebody new and leads on from there', async () => {
    localStorage.removeItem('baton.aboutRead');
    route({ '/api/study': () => respond(200, overview) });
    renderIn(<Researcher onOpen={() => {}} />);

    expect(await screen.findByRole('heading', { name: 'What is Baton?' })).toBeInTheDocument();
    expect(screen.getByText(/Nurses should not read it before they have finished/)).toBeInTheDocument();
    expect(screen.getByText(/The numbers below are made up/)).toBeInTheDocument();
    expect(document.querySelector('.about .bars')).toHaveAttribute('data-seen'); // without it the bars stay empty

    const last = screen.getByRole('heading', { name: 'What happens next?' }).closest('section')!;
    await userEvent.click(within(last).getByRole('button', { name: 'Participants' }));
    expect(screen.queryByRole('heading', { name: 'What is Baton?' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'What is Baton?' })).toHaveLength(1);
    cleanup();
    renderIn(<Researcher onOpen={() => {}} />); // the next time it opens on the participants
    await screen.findByRole('button', { name: 'What is Baton?' });
    expect(screen.queryByRole('heading', { name: 'What is Baton?' })).not.toBeInTheDocument();
  });

  it('has a contents list that goes to every part and back', async () => {
    const seen: (string | null)[] = [];
    const before = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) {
      seen.push(this.textContent);
    };
    try {
      route({ '/api/study': () => respond(200, overview) });
      renderIn(<Researcher onOpen={() => {}} />);
      await userEvent.click((await screen.findAllByRole('button', { name: 'What is Baton?' }))[0]!);
      const list = screen.getByRole('navigation', { name: 'Contents' });
      const parts = [...document.querySelectorAll('.about > section h2')].map((h) => h.textContent);
      expect(within(list).getAllByRole('button').map((b) => b.textContent)).toEqual(parts);

      for (const part of parts) {
        await userEvent.click(within(list).getByRole('button', { name: part! }));
        expect(screen.getByRole('heading', { name: part! })).toHaveFocus();
      }
      await userEvent.click(screen.getAllByRole('button', { name: /Contents/ })[0]!);
      expect(seen).toEqual([...parts, 'Contents']);
    } finally {
      Element.prototype.scrollIntoView = before;
    }
  });

  it('says how long the running analysis still needs', async () => {
    let finish = (_: Response) => {};
    route({
      '/api/study': () => respond(200, overview),
      '/api/study/report': () => respond(200, withPeople(6)),
      '/api/study/analysis': () => new Promise<Response>((r) => (finish = r)) as unknown as Response,
      '/api/study/analysis/progress': () => respond(200, { running: true, done: 0.4, secondsLeft: 28 }),
    });
    renderIn(<Researcher onOpen={() => {}} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Report' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Run the analysis' }));

    expect(await screen.findByText('About 30 seconds left')).toBeInTheDocument();
    expect(screen.getByText('40% done')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Progress of the analysis' })).toHaveAttribute('aria-valuenow', '40');

    finish(respond(200, { participants: 6, ranAt: '2026-12-02T09:00:00Z', tests: [tested], checks: [] }));
    await waitFor(() => expect(screen.queryByRole('progressbar')).not.toBeInTheDocument());
  });

  it('keeps the analysis off without R', async () => {
    route({ '/api/study': () => respond(200, overview), '/api/study/report': () => respond(200, { ...withPeople(2), canAnalyse: false }) });
    renderIn(<Researcher onOpen={() => {}} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Report' }));

    expect(await screen.findByRole('button', { name: 'Run the analysis' })).toBeDisabled();
    expect(screen.getByText(/The R program that runs the analysis was not found/)).toBeInTheDocument();
  });

  it('says so when nobody has finished, and still shows the target', async () => {
    route({ '/api/study': () => respond(200, overview), '/api/study/report': () => respond(200, emptyReport) });
    renderIn(<Researcher onOpen={() => {}} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Report' }));

    expect(await screen.findByRole('heading', { name: 'No results yet' })).toBeInTheDocument();
    expect(screen.getByRole('row', { name: /48\s*target/ })).toHaveTextContent('84%');
  });

  it('offers the CSV download', async () => {
    route({ '/api/study': () => respond(200, overview) });
    renderIn(<Researcher onOpen={() => {}} />);

    expect(await screen.findByRole('link', { name: 'Download everybody’s CSV' })).toHaveAttribute('href', '/api/study/export.csv');
  });
});
