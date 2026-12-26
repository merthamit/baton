import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderIn } from '../test/render';
import { point } from '../fixtures';
import { en } from '../i18n/en';
import { tr } from '../i18n/tr';
import { CaseScreen } from './CaseScreen';
import { About } from './About';
import { Checks } from './Checks';
import { Closing } from './Closing';
import { clearDrafts, draftKey, readDraft } from './draft';
import { isLeft, joinedWith, leave, reopen } from './left';
import { Questionnaires } from './Questionnaires';
import { Researcher } from './Researcher';
import { StudyApp } from './StudyApp';
import type { CaseAnswer, CaseView, CheckPoint, ExpertSummary, StudyOverview } from './studyClient';

vi.mock('./motion', async (original) => ({ ...(await original<typeof import('./motion')>()), partMs: 0 }));

const answer = (status: number, body?: unknown) =>
  body === undefined ? new Response(null, { status }) : new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** Replies by "METHOD /path"; every call is kept. */
function server(routes: Record<string, (init?: RequestInit) => Response>) {
  const calls: string[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${url.split('?')[0]}`;
    calls.push(key);
    return Promise.resolve(routes[key]?.(init) ?? answer(404, { title: 'Not found' }));
  });
  return calls;
}

const view: CaseView = {
  id: 'S01',
  patient: { age: 67, sex: 'F', story: 'Eight hours after a hip replacement.', details: [] },
  points: [point({ at: '2026-11-24T02:00:00+03:00', total: 7, risk: 'High' })],
  concern: null,
  aiAlert: null,
};

const open = (over: object) => ({
  id: 'a1', participant: 'H02', joinCode: 'KTR852', conditionSet: 'ABC', booklet: 2, startedAt: '2027-03-01T09:00:00Z', answered: 0, total: 24,
  status: 'InProgress' as const, begun: false, current: true, profile: null, note: null, ...over,
});
const overview: StudyOverview = {
  studyId: 's', version: 'v1', caseCount: 72, casesEach: 24, offersAi: true,
  sessions: [open({ id: 'd1', participant: 'H01', status: 'Completed', begun: true, answered: 24 }), open({}), open({ id: 'o1', participant: 'OLD', current: false, status: 'Completed', begun: true })],
  conditions: 'ABC', target: 72, nextCodes: { ab: 'H03', abc: 'H03' },
  balance: { booklets: [1, 2, 3].map((booklet) => ({ booklet, completed: booklet === 1 ? 1 : 0, open: booklet === 2 ? 1 : 0 })), fewestAnswers: 0, mostAnswers: 1 },
  approved: 0, madeUp: false, backedUpAt: null, lost: null, joinAddresses: ['http://10.0.0.5:5188/study'], online: false, closed: false, role: 'Admin', waiting: 0, name: '',
};

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem('baton.aboutRead', 'yes');
});

/** Every part of the case is in its place and the clock has started, in the frame after that. */
const started = async () => {
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument(), { timeout: 4000 });
  await act(async () => void (await new Promise((painted) => requestAnimationFrame(painted))));
};

describe('what NEWS2 is', () => {
  const same = (cue: Partial<CaseView>) => renderIn(<CaseScreen view={{ ...view, concern: null, aiAlert: null, ...cue }} heading="Case 1" onSubmit={async () => null} />);

  it('opens from the score and closes with Escape, a press outside, a second press and its own button', async () => {
    same({});
    await started();
    const score = screen.getByRole('button', { name: /What is NEWS2\?/ });
    const opened = () => score.getAttribute('aria-expanded');
    const closers = [
      () => userEvent.keyboard('{Escape}'),
      () => userEvent.click(document.body),
      () => userEvent.click(score),
      () => userEvent.click(screen.getByRole('button', { name: 'Close' })),
    ];
    for (const close of closers) {
      await userEvent.click(score);
      expect(opened()).toBe('true');
      expect(screen.getByText(/National Early Warning Score 2/)).toBeInTheDocument();
      await close();
      expect(opened()).toBe('false');
      expect(screen.queryByText(/National Early Warning Score 2/)).not.toBeInTheDocument();
    }
    score.focus();
    await userEvent.keyboard('{Enter}');
    expect(opened()).toBe('true');
  });

  it('says the same on every screen and never what to do', async () => {
    const said: string[] = [];
    for (const cue of [{}, { concern: { level: 3, reason: 'Pale.', time: '01:30', by: 'Night nurse' } }, { aiAlert: { level: 'High' as const, message: 'High risk.' } }]) {
      const { unmount } = same(cue);
      await started();
      await userEvent.click(screen.getByRole('button', { name: /What is NEWS2\?/ }));
      said.push(document.querySelector('.news2-note')!.textContent!);
      unmount();
    }
    expect(new Set(said).size).toBe(1);
    for (const texts of [en, tr]) {
      expect([texts.studyNews2What, ...texts.studyNews2Lines].join(' ')).not.toMatch(/doctor|doktor|hekim|call|çağır|sık ölç|more often|[5-7] (or|ve)/i);
    }
  });

  it('counts how often and how long it was open, without taking that off the decision time', async () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(0);
    const onSubmit = vi.fn(async (_: CaseAnswer) => null);
    renderIn(<CaseScreen view={view} heading="Case 1" onSubmit={onSubmit} />);
    await started();
    const score = screen.getByRole('button', { name: /What is NEWS2\?/ });
    const at = (ms: number, what: () => void) => {
      now.mockReturnValue(ms);
      what();
    };
    at(1000, () => fireEvent.click(score));
    at(4000, () => fireEvent.click(score));
    at(5000, () => fireEvent.click(score));
    at(7000, () => fireEvent.click(screen.getByRole('radio', { name: 'Call the doctor' }))); // closes it
    at(7100, () => fireEvent.click(score)); // read again after the decision: not decision time
    at(7900, () => fireEvent.click(score));
    fireEvent.click(screen.getByRole('radio', { name: '8' }));
    fireEvent.click(screen.getByRole('radio', { name: /Fairly sure/ }));
    at(8000, () => fireEvent.click(screen.getByRole('button', { name: 'Save and continue' })));
    now.mockRestore();
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0]![0]).toMatchObject({ rtMs: 7000, infoOpens: 2, infoMs: 5000 });
  });
});

it('writes a case left open for hours as one hour, which the server accepts', async () => {
  const now = vi.spyOn(performance, 'now').mockReturnValue(0);
  const onSubmit = vi.fn(async (_: CaseAnswer) => null);
  renderIn(<CaseScreen view={view} heading="Case 1" onSubmit={onSubmit} />);
  await started();
  now.mockReturnValue(9 * 3_600_000);
  fireEvent.click(screen.getByRole('radio', { name: 'Call the doctor' }));
  fireEvent.click(screen.getByRole('radio', { name: '8' }));
  fireEvent.click(screen.getByRole('radio', { name: /Fairly sure/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
  now.mockRestore();
  await waitFor(() => expect(onSubmit).toHaveBeenCalled());
  expect(onSubmit.mock.calls[0]![0]).toMatchObject({ rtMs: 3_600_000, firstRtMs: 3_600_000 });
});

describe('nothing chosen is lost on a reload', () => {
  const key = draftKey('s1', 'case-0');

  it('keeps the choices of a case and goes on counting the time from where it was', async () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
    const first = renderIn(<CaseScreen view={view} draft={key} heading="Case 1" onSubmit={async () => null} />);
    await started();
    now.mockReturnValue(5000);
    fireEvent.click(screen.getByRole('radio', { name: 'Continue as planned' }));
    fireEvent.click(screen.getByRole('radio', { name: '8' }));
    now.mockReturnValue(9000);
    fireEvent(window, new Event('pagehide')); // the browser is closed eight seconds into the case
    first.unmount();

    now.mockReturnValue(500_000);
    const onSubmit = vi.fn(async (_: CaseAnswer) => null);
    renderIn(<CaseScreen view={view} draft={key} heading="Case 1" onSubmit={onSubmit} />);
    await started();
    expect(screen.getByRole('radio', { name: 'Continue as planned' })).toBeChecked();
    expect(screen.getByRole('radio', { name: '8' })).toBeChecked();
    now.mockReturnValue(502_000);
    fireEvent.click(screen.getByRole('radio', { name: 'Call the doctor' }));
    fireEvent.click(screen.getByRole('radio', { name: /Fairly sure/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
    now.mockRestore();

    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0]![0]).toEqual({ decision: 'CallDoctor', worry: 8, confidence: 3, rtMs: 10_000, firstDecision: 'ContinueRoutine', firstRtMs: 4000, infoOpens: 0, infoMs: 0 });
  });

  it('does not count the time in which the page could not be seen', async () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(0);
    const seen = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    const look = (state: DocumentVisibilityState) => {
      seen.mockReturnValue(state);
      fireEvent(document, new Event('visibilitychange'));
    };
    const onSubmit = vi.fn(async (_: CaseAnswer) => null);
    renderIn(<CaseScreen view={view} heading="Case 1" onSubmit={onSubmit} />);
    await started();
    now.mockReturnValue(3000);
    look('hidden');
    now.mockReturnValue(63_000);
    look('visible');
    now.mockReturnValue(64_000);
    fireEvent.click(screen.getByRole('radio', { name: 'Call the doctor' }));
    fireEvent.click(screen.getByRole('radio', { name: '8' }));
    fireEvent.click(screen.getByRole('radio', { name: /Fairly sure/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
    now.mockRestore();

    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0]![0].rtMs).toBe(4000);
  });

  it('a double press saves once', async () => {
    let done: (problem: null) => void = () => {};
    const onSubmit = vi.fn((_: CaseAnswer) => new Promise<null>((resolve) => (done = resolve)));
    renderIn(<CaseScreen view={view} heading="Case 1" onSubmit={onSubmit} />);
    for (const name of ['Call the doctor', '8', /Fairly sure/]) {
      fireEvent.click(await screen.findByRole('radio', { name }));
    }
    const save = screen.getByRole('button', { name: 'Save and continue' });
    fireEvent.click(save);
    fireEvent.click(save);
    expect(onSubmit).toHaveBeenCalledTimes(1);
    await act(async () => done(null));
  });

  it('keeps the questionnaires and the last page, until the session is cleared', async () => {
    const sus = Array.from({ length: 10 }, (_, i) => `Statement ${i + 1}`);
    const forms = renderIn(<Questionnaires sus={sus} tlx={[]} draft={draftKey('s1', 'questionnaires')} onSubmit={async () => null} />);
    await userEvent.click(within(screen.getByRole('radiogroup', { name: /Statement 3/ })).getAllByRole('radio')[3]!);
    forms.unmount();
    renderIn(<Questionnaires sus={sus} tlx={[]} draft={draftKey('s1', 'questionnaires')} onSubmit={async () => null} />).unmount();
    expect(readDraft<{ susAnswers: (number | null)[] }>(draftKey('s1', 'questionnaires'))!.susAnswers[2]).toBe(4);

    const last = renderIn(<Closing screens={['News2', 'Concern']} draft={draftKey('s1', 'closing')} onSubmit={async () => null} />);
    await userEvent.type(screen.getByLabelText(/How did you use/), 'Both.');
    last.unmount();
    renderIn(<Closing screens={['News2', 'Concern']} draft={draftKey('s1', 'closing')} onSubmit={async () => null} />);
    expect(screen.getByLabelText(/How did you use/)).toHaveValue('Both.');

    window.localStorage.setItem(draftKey('s2', 'closing'), '{}');
    clearDrafts('s1');
    expect(Object.keys(window.localStorage).filter((k) => k.startsWith('baton-draft'))).toEqual([draftKey('s2', 'closing')]);
  });
});

describe('another device', () => {
  it('asks for the entry code instead of showing the other participants, and opens that session', async () => {
    const id = 'a'.repeat(32);
    const calls = server({
      'GET /api/study': () => answer(403, { title: 'Study step refused', type: 'urn:baton:study:local-only' }),
      'GET /api/study/join/KTR852': () => answer(200, { sessionId: id }),
    });
    window.history.replaceState({ inside: true, depth: 0 }, '', '/study');
    renderIn(<StudyApp />);

    const field = await screen.findByLabelText('Entry code');
    await waitFor(() => expect(document.title).toBe('Baton'));
    await userEvent.type(field, 'ktr-85');
    expect(screen.getByRole('button', { name: 'Start' })).toBeDisabled();
    await userEvent.type(field, '2');
    await userEvent.click(screen.getByRole('button', { name: 'Start' }));

    await waitFor(() => expect(window.location.search).toBe(`?session=${id}`));
    expect(calls).toContain('GET /api/study/join/KTR852');
    window.history.replaceState(null, '', '/');
  });

  it('fills in the code that came in the link, so the nurse only presses Start, also where the researcher is signed in', async () => {
    server({ 'GET /api/study': () => answer(200, { ...overview, online: true, closed: true }) });
    window.history.replaceState(null, '', '/study?kod=ktr-852');
    renderIn(<StudyApp />);
    expect(await screen.findByLabelText('Entry code')).toHaveValue('KTR852');
    expect(screen.getByRole('button', { name: 'Start' })).toBeEnabled();
    window.history.replaceState(null, '', '/');
  });

  it('does not take the next nurse back into a session that was left on this tablet', async () => {
    const id = 'b'.repeat(32);
    server({ 'GET /api/study': () => answer(403, {}) });
    joinedWith(id, 'KTR852');
    leave(id);
    window.history.replaceState({ inside: true, depth: 1 }, '', `/study?session=${id}`);
    renderIn(<StudyApp />);
    expect(await screen.findByLabelText('Entry code')).toHaveValue('');
    cleanup();

    window.history.replaceState(null, '', '/study?kod=KTR852'); // nor the link with her code
    renderIn(<StudyApp />);
    expect(await screen.findByLabelText('Entry code')).toHaveValue('');
    reopen(id);
    expect(isLeft(id) || isLeft('KTR852')).toBe(false);
    window.history.replaceState(null, '', '/');
  });

  it('says so when no session has the code', async () => {
    server({ 'GET /api/study': () => answer(403, {}) });
    window.history.replaceState({ inside: true, depth: 0 }, '', '/study');
    renderIn(<StudyApp />);
    await userEvent.type(await screen.findByLabelText('Entry code'), 'AAAAAA');
    await userEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No session has this code.');
    window.history.replaceState(null, '', '/');
  });
});

describe('who may see what', () => {
  const openApp = (inside = true) => {
    window.history.replaceState({ inside, depth: 0 }, '', '/study');
    renderIn(<StudyApp />);
  };
  afterEach(() => window.history.replaceState(null, '', '/'));
  const inside = { ...overview, online: true, closed: true };
  const closed = (why: string) => answer(401, { type: `urn:baton:study:${why}` });

  it('shows a nurse only the entry code, and lets the admin in with the password and out again', async () => {
    let signedIn = false;
    server({
      'GET /api/study': () => (signedIn ? answer(200, inside) : closed('sign-in')),
      'POST /api/study/sign-in': (init) => {
        signedIn = String(init?.body).includes('right-password');
        return signedIn ? answer(204) : closed('wrong-password');
      },
      'POST /api/study/sign-out': () => {
        signedIn = false;
        return answer(204);
      },
    });
    openApp();

    expect(await screen.findByLabelText('Entry code')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Report' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Research team sign-in' }));
    await userEvent.type(screen.getByLabelText('Your name'), 'admin');
    await userEvent.type(screen.getByLabelText('Password'), 'wrong');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The name or the password is wrong.');

    await userEvent.clear(screen.getByLabelText('Password'));
    await userEvent.type(screen.getByLabelText('Password'), 'right-password');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
    expect(await screen.findByLabelText('Entry code')).toBeInTheDocument();
  });

  it('registers somebody new, who then waits', async () => {
    const sent: string[] = [];
    server({
      'GET /api/study': () => closed('sign-in'),
      'POST /api/study/register': (init) => {
        sent.push(String(init?.body));
        return answer(204);
      },
      'POST /api/study/sign-in': () => answer(409, { type: 'urn:baton:study:waiting' }),
    });
    openApp();
    await userEvent.click(await screen.findByRole('button', { name: 'Register' }));
    await userEvent.type(screen.getByLabelText('Your name'), 'Some One');
    await userEvent.type(screen.getByLabelText('New password'), 'long-enough');
    await userEvent.type(screen.getByLabelText('New password again'), 'something-else');
    await userEvent.click(screen.getByRole('button', { name: 'Register' }));
    expect(screen.getByRole('alert')).toHaveTextContent('The two passwords are not the same.');
    expect(sent).toHaveLength(0);

    await userEvent.clear(screen.getByLabelText('New password again'));
    await userEvent.type(screen.getByLabelText('New password again'), 'long-enough');
    await userEvent.click(screen.getByRole('button', { name: 'Register' }));
    expect(await screen.findByRole('status')).toHaveTextContent('You are registered.');

    await userEvent.type(screen.getByLabelText('Password'), 'long-enough');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('not approved yet');
  });

  it('lets the admin give a role', async () => {
    let role = 'Waiting';
    server({
      'GET /api/study': () => answer(200, { ...inside, waiting: 1 }),
      'GET /api/study/members': () => answer(200, [{ id: 'm1', name: 'Some One', askedAt: '2026-12-14T09:00:00Z', role }]),
      'POST /api/study/members/m1': (init) => {
        role = (JSON.parse(String(init?.body)) as { role: string }).role;
        return answer(204);
      },
    });
    openApp();
    await userEvent.click(await screen.findByRole('button', { name: 'Members (1 new)' }));
    const choice = await screen.findByRole('group', { name: 'Role of Some One' });
    expect(within(choice).getByRole('button', { name: 'No access' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(within(choice).getByRole('button', { name: 'Researcher' }));
    await waitFor(() => expect(within(choice).getByRole('button', { name: 'Researcher' })).toHaveAttribute('aria-pressed', 'true'));
  });

  it('shows the admin who was here and what they downloaded', async () => {
    const at = new Date().toISOString();
    const one = { at, account: 'a', name: 'Some One', detail: null, times: 1 };
    server({
      'GET /api/study': () => answer(200, inside),
      'GET /api/study/visits': () =>
        answer(200, {
          last: [{ account: 'a', name: 'Some One', at }],
          all: [{ ...one, kind: 'DownloadedCsv', detail: 'P07' }, { ...one, kind: 'SignedIn' }, { ...one, kind: 'WrongPassword', account: null, name: null, times: 4 }],
        }),
    });
    openApp();
    await userEvent.click(await screen.findByRole('button', { name: 'Visits' }));
    expect(await screen.findByText('Here now')).toBeInTheDocument();
    expect(screen.getByText('Downloaded the CSV of P07')).toBeInTheDocument();
    expect(screen.getByText('Signed in')).toBeInTheDocument();
    expect(screen.getByText('A name nobody has')).toBeInTheDocument();
    expect(screen.getByText('Wrong password, 4 times')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Participants' })).toHaveAttribute('aria-pressed', 'true'));
  });

  it('shows how long somebody stayed and what they opened, also for one person alone', async () => {
    const at = '2026-12-14T09:00:00Z';
    const one = { at, account: 'a', name: 'Some One', detail: null, times: 1, until: null };
    server({
      'GET /api/study': () => answer(200, inside),
      'GET /api/study/visits': () =>
        answer(200, {
          last: [{ account: 'a', name: 'Some One', at, minutes: 75 }, { account: '', name: '', at, minutes: 3 }],
          all: [
            { ...one, kind: 'SignedOut' },
            { ...one, kind: 'Opened', detail: 'report' },
            { ...one, kind: 'SignedIn', until: '2026-12-14T09:12:00Z' },
            { ...one, kind: 'SignedIn', account: '', name: '' },
          ],
        }),
    });
    openApp();
    await userEvent.click(await screen.findByRole('button', { name: 'Visits' }));
    expect(await screen.findByText('1 h 15 min in all')).toBeInTheDocument();
    expect(screen.getByText('Opened: Report')).toBeInTheDocument();
    expect(screen.getByText('Signed out')).toBeInTheDocument();
    expect(screen.getByText('Signed in · stayed 12 min')).toBeInTheDocument();
    expect(screen.getAllByText('Admin')).toHaveLength(2);

    await userEvent.click(screen.getByRole('button', { name: 'Only Some One' }));
    expect(screen.getAllByText('Admin')).toHaveLength(1); // left in the list of last visits only
    await userEvent.click(screen.getByRole('button', { name: 'Everybody' }));
    expect(screen.getAllByText('Admin')).toHaveLength(2);
  });

  it('shows how long each page was looked at and what the pointer rested on', async () => {
    const at = '2026-12-14T09:00:00Z';
    server({
      'GET /api/study': () => answer(200, inside),
      'GET /api/study/visits': () =>
        answer(200, {
          last: [{ account: 'a', name: 'Some One', at }],
          all: [],
          attention: { a: [{ place: 'report', seconds: 95, rested: [{ name: 'Run the analysis', seconds: 12, times: 3 }] }] },
        }),
    });
    openApp();
    await userEvent.click(await screen.findByRole('button', { name: 'Visits' }));
    expect(await screen.findByText('1 min 35 s')).toBeInTheDocument();
    expect(screen.getByText('Run the analysis')).toHaveTextContent('Run the analysis 12 s · 3 times');
  });

  it('tells a member, not the admin, that the admin sees this', async () => {
    server({ 'GET /api/study': () => answer(200, { ...inside, role: 'Viewer' }) });
    openApp();
    expect(await screen.findByText(/^The admin sees how long you stay/)).toBeInTheDocument();
    cleanup();
    server({ 'GET /api/study': () => answer(200, inside) });
    openApp();
    await screen.findByRole('button', { name: 'Visits' });
    expect(screen.queryByText(/^The admin sees how long you stay/)).not.toBeInTheDocument();
  });

  it('tells the server which part of the screen somebody opened', async () => {
    const places: string[] = [];
    server({
      'GET /api/study': () => answer(200, inside),
      'POST /api/study/me/place': (init) => {
        places.push((JSON.parse(String(init?.body)) as { place: string }).place);
        return answer(204);
      },
    });
    openApp();
    await userEvent.click(await screen.findByRole('button', { name: 'Report' }));
    await waitFor(() => expect(places).toEqual(['people', 'report']));
  });

  it('writes nothing down while the opening still covers the screen', async () => {
    const calls = server({ 'GET /api/study': () => answer(200, inside), 'POST /api/study/me/place': () => answer(204) });
    openApp(false);
    const on = await screen.findByRole('button', { name: 'Go on' });
    expect(calls).not.toContain('POST /api/study/me/place');
    await userEvent.click(on);
    await waitFor(() => expect(calls).toContain('POST /api/study/me/place'));
  });

  it('says the new name is saved', async () => {
    let name = 'Some One';
    server({
      'GET /api/study': () => answer(200, { ...inside, role: 'Researcher', name }),
      'POST /api/study/me/name': (init) => {
        name = (JSON.parse(String(init?.body)) as { name: string }).name;
        return answer(204);
      },
    });
    openApp();
    await userEvent.click(await screen.findByRole('button', { name: 'My profile' }));
    const field = await screen.findByLabelText('Your name');
    await userEvent.clear(field);
    await userEvent.type(field, 'New Name');
    await userEvent.click(screen.getByRole('button', { name: 'Save the name' }));
    expect(await screen.findByText('Your name has changed.')).toBeInTheDocument();
  });

  it('leaves the researcher screen in every tab when somebody signs out in one', async () => {
    let signedIn = true;
    server({ 'GET /api/study': () => (signedIn ? answer(200, inside) : closed('sign-in')) });
    openApp();
    expect(await screen.findByRole('button', { name: 'Participants' })).toBeInTheDocument();
    signedIn = false;
    new BroadcastChannel('baton-study').postMessage('signed-out');
    expect(await screen.findByLabelText('Entry code', {}, { timeout: 3000 })).toBeInTheDocument();
  });

  it('lets somebody change their password in the profile', async () => {
    const sent: string[] = [];
    let right = false;
    server({
      'GET /api/study': () => answer(200, { ...inside, role: 'Viewer', name: 'Some One', sessions: [] }),
      'POST /api/study/me/password': (init) => {
        sent.push(String(init?.body));
        return right ? answer(204) : answer(400, { type: 'urn:baton:study:wrong-password' });
      },
    });
    openApp();
    await userEvent.click(await screen.findByRole('button', { name: 'My profile' }));
    expect(screen.getByLabelText('Your name')).toHaveValue('Some One');
    await userEvent.type(screen.getByLabelText('Password of now'), 'not-this-one');
    await userEvent.type(screen.getByLabelText('New password'), 'a-new-one');
    await userEvent.type(screen.getByLabelText('New password again'), 'a-new-two');
    await userEvent.click(screen.getByRole('button', { name: 'Change the password' }));
    expect(screen.getByRole('alert')).toHaveTextContent('The two passwords are not the same.');
    expect(sent).toHaveLength(0);

    await userEvent.clear(screen.getByLabelText('New password again'));
    await userEvent.type(screen.getByLabelText('New password again'), 'a-new-one');
    await userEvent.click(screen.getByRole('button', { name: 'Change the password' }));
    expect(await screen.findByText('The password of now is wrong.')).toBeInTheDocument();
    right = true;
    await userEvent.click(screen.getByRole('button', { name: 'Change the password' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Your password has changed.');
    expect(screen.getByLabelText('Password of now')).toHaveValue('');
  });

  it('signs out from the opening', async () => {
    let signedIn = true;
    server({
      'GET /api/study': () => (signedIn ? answer(200, inside) : closed('sign-in')),
      'POST /api/study/sign-out': () => {
        signedIn = false;
        return answer(204);
      },
    });
    openApp(false);
    const opening = within(document.querySelector<HTMLElement>('.opening')!);
    expect(await opening.findByText('Signed in as Admin.')).toBeInTheDocument(); // the account menu says it too
    await userEvent.click(opening.getByRole('button', { name: 'Sign out' }));
    expect(await opening.findByRole('button', { name: 'Register' })).toBeInTheDocument();
    expect(opening.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();
  });

  it('shows a viewer the explanation and the report only', async () => {
    server({ 'GET /api/study': () => answer(200, { ...inside, role: 'Viewer', sessions: [] }) });
    openApp();
    await screen.findByRole('heading', { name: 'What is Baton?' });
    expect(screen.getAllByRole('button', { name: 'Report' }).length).toBeGreaterThan(0);
    for (const hidden of ['Participants', 'Experts', 'Members', 'Visits', 'Create the codes']) {
      expect(screen.queryByRole('button', { name: hidden })).not.toBeInTheDocument();
    }
  });

  it('asks a desk for its first password and locks it when a nurse gets the computer', async () => {
    let state = 'choose-password';
    const id = 'b'.repeat(32);
    server({
      'GET /api/study': () => (state === 'open' ? answer(200, { ...overview, sessions: [open({ id })], closed: true }) : closed(state)),
      'POST /api/study/password': () => {
        state = 'open';
        return answer(204);
      },
      'POST /api/study/sign-out': () => {
        state = 'desk-sign-in';
        return answer(204);
      },
    });
    openApp();
    await userEvent.type(await screen.findByLabelText('New password'), 'desk-password');
    await userEvent.type(screen.getByLabelText('New password again'), 'desk-password');
    await userEvent.click(screen.getByRole('button', { name: 'Save the password' }));

    await userEvent.click(await screen.findByRole('button', { name: 'Open' }));
    await waitFor(() => expect(window.location.search).toBe(`?session=${id}`));
    expect(state).toBe('desk-sign-in');
  });

  it('lets the researcher try a session out, comes back signed in, and Back passes over the session that was left', async () => {
    const id = 'c'.repeat(32);
    const calls = server({
      'GET /api/study': () => answer(200, inside),
      'POST /api/study/sessions': () => answer(201, { sessionId: id }),
      // the case is still coming: only the way out matters here
      [`GET /api/study/sessions/${id}`]: () => new Promise<Response>(() => undefined) as unknown as Response,
    });
    openApp();
    await userEvent.click(await screen.findByRole('button', { name: 'Try it myself' }));
    await waitFor(() => expect(window.location.search).toBe(`?session=${id}`));
    expect(calls).not.toContain('POST /api/study/sign-out');

    await userEvent.click(screen.getByRole('button', { name: 'Leave the test' }));
    await userEvent.click(screen.getByRole('button', { name: 'Home' }));
    expect(await screen.findByRole('button', { name: 'Try it myself' })).toBeInTheDocument();
    expect(window.location.search).toBe('');

    act(() => window.history.back());
    await waitFor(() => expect(window.location.search).toBe(''));
    expect(screen.getByRole('button', { name: 'Try it myself' })).toBeInTheDocument();
  });
});

describe('a question left empty', () => {
  it('is marked and gets the focus, and the mark goes with the answer', async () => {
    renderIn(<Closing screens={['News2', 'Concern']} onSubmit={async () => null} />);
    const marked = () => [...document.querySelectorAll('[data-missing]')];
    expect(marked()).toHaveLength(0);

    await userEvent.click(screen.getByRole('button', { name: en.studyFinish }));
    expect(marked()).toHaveLength(5); // three rankings, one slider, the text
    expect(marked()[0]).toContainElement(document.activeElement as HTMLElement);

    const text = screen.getByLabelText(/How did you use/);
    expect(text).toBeRequired();
    await userEvent.type(text, 'Read it last');
    expect(marked()).toHaveLength(4);
  });
});

describe('a code for a nurse on her own phone', () => {
  it('makes one code with one press and gives the link and a message ready to send', async () => {
    const writes: string[] = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (x: string) => (writes.push(x), Promise.resolve()) } });
    const calls = server({
      'GET /api/study': () => answer(200, { ...overview, approved: 72 }),
      'POST /api/study/sessions/many': () => answer(200, { opened: 1, codes: [{ id: 'n1', participant: 'H07', joinCode: 'KTR852' }] }),
    });
    renderIn(<Researcher onOpen={() => {}} />);
    const box = await screen.findByRole('region', { name: 'A nurse joins from her own phone' });
    await userEvent.click(within(box).getByRole('button', { name: 'Make a code' }));

    expect(await within(box).findByText('KTR-852')).toBeInTheDocument();
    expect(within(box).getByText('H07')).toBeInTheDocument();
    expect(within(box).getByText('http://10.0.0.5:5188/study?kod=KTR852')).toBeInTheDocument();
    expect(calls).toContain('POST /api/study/sessions/many');
    await userEvent.click(within(box).getByRole('button', { name: 'Copy the message' }));
    expect(writes[0]).toContain('http://10.0.0.5:5188/study?kod=KTR852');
    expect(writes[0]).toContain('KTR-852');
    await userEvent.click(within(box).getByText('http://10.0.0.5:5188/study?kod=KTR852'));
    expect(writes[1]).toBe('http://10.0.0.5:5188/study?kod=KTR852');
    expect(within(box).getByText('Copied ✓')).toBeInTheDocument();
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    await userEvent.click(within(box).getByText('http://10.0.0.5:5188/study?kod=KTR852'));
    expect(within(box).getByText(/Could not copy/)).toBeInTheDocument();
    const older: string[] = [];
    document.execCommand = () => older.push((document.activeElement as HTMLTextAreaElement).value) > 0;
    await userEvent.click(within(box).getByText('http://10.0.0.5:5188/study?kod=KTR852'));
    expect(older).toEqual(['http://10.0.0.5:5188/study?kod=KTR852']);
    expect(within(box).getByText('Copied ✓')).toBeInTheDocument();
    Reflect.deleteProperty(document, 'execCommand');
    expect(within(box).getByRole('link', { name: 'Send on WhatsApp' })).toHaveAttribute('href', expect.stringContaining('https://wa.me/?text='));
    expect(within(box).queryByText(/opens on this computer only/)).not.toBeInTheDocument();
  });

  it('says so when the link opens on this computer only', async () => {
    server({
      'GET /api/study': () => answer(200, { ...overview, approved: 72, online: true, joinAddresses: ['http://localhost:5188/study'] }),
      'POST /api/study/sessions/many': () => answer(200, { opened: 1, codes: [{ id: 'n1', participant: 'H07', joinCode: 'KTR852' }] }),
    });
    renderIn(<Researcher onOpen={() => {}} />);
    const box = await screen.findByRole('region', { name: 'A nurse joins from her own phone' });
    await userEvent.click(within(box).getByRole('button', { name: 'Make a code' }));

    expect(await within(box).findByText('http://localhost:5188/study?kod=KTR852')).toBeInTheDocument();
    expect(within(box).getByText(/opens on this computer only/)).toBeInTheDocument();
  });
});

describe('cases that no expert has approved', () => {
  const begin = (over: Partial<StudyOverview>) => {
    const calls = server({
      'GET /api/study': () => answer(200, { ...overview, sessions: [], ...over }),
      'POST /api/study/sessions/many': () => answer(200, { opened: 12 }),
    });
    renderIn(<Researcher onOpen={() => {}} />);
    return calls;
  };
  const many = async () => userEvent.click(await screen.findByRole('button', { name: 'Create the codes' }));
  const sent = 'POST /api/study/sessions/many';

  it('asks first, and the careful answer is the main button', async () => {
    const calls = begin({});
    await many();
    const stop = screen.getByRole('button', { name: 'Cancel' });
    expect(stop).toHaveFocus();
    expect(stop).toHaveClass('primary');
    await userEvent.click(stop);
    expect(calls).not.toContain(sent);

    await many();
    await userEvent.click(screen.getByRole('button', { name: 'Start anyway' }));
    expect(calls).toContain(sent);
  });

  it('does not ask once all are approved, in the made-up trial, or after the key is locked', async () => {
    for (const over of [{ approved: 72 }, { madeUp: true }, { sessions: overview.sessions }]) {
      const calls = begin(over);
      await many();
      expect(calls).toContain(sent);
      cleanup();
    }
  });
});

describe('one session', () => {
  it('downloads one person\u2019s CSV and corrects what was typed wrong', async () => {
    const profile = { role: 'Nurse', experience: 'From3To5', news2Used: true, aiAtWork: false, aiTrust: 3 } as unknown as StudyOverview['sessions'][number]['profile'];
    const sent: unknown[] = [];
    server({
      'GET /api/study': () => answer(200, { ...overview, sessions: [open({ id: 'd1', participant: 'H01', status: 'Completed', begun: true, answered: 24, profile }), open({})] }),
      'POST /api/study/sessions/d1/edit': (init) => {
        sent.push(JSON.parse(String(init?.body)));
        return sent.length === 1 ? answer(409, { type: 'urn:baton:study:code-taken' }) : answer(204);
      },
      'GET /api/study/sessions/d1/answers': () =>
        answer(200, [
          { index: 0, caseId: 'V27', condition: 'A', decision: 'ContinueRoutine', worry: 2, confidence: 4, changedFrom: null },
          { index: 1, caseId: 'V03', condition: 'B', decision: 'IncreaseMonitoring', worry: 5, confidence: 3, changedFrom: 'CallDoctor' },
        ]),
      'POST /api/study/sessions/d1/answers/0': (init) => {
        sent.push(JSON.parse(String(init?.body)));
        return answer(204);
      },
    });
    renderIn(<Researcher onOpen={() => {}} />);

    expect(await screen.findByRole('link', { name: 'Download the CSV of H01' })).toHaveAttribute('href', '/api/study/sessions/d1/export.csv');
    expect(screen.queryByRole('link', { name: 'Download the CSV of H02' })).not.toBeInTheDocument(); // nothing answered yet

    await userEvent.click(screen.getByRole('button', { name: 'Edit H01' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.clear(within(dialog).getByLabelText(en.studyColCode));
    await userEvent.type(within(dialog).getByLabelText(en.studyColCode), 'H02');
    await userEvent.selectOptions(within(dialog).getByLabelText(en.studyAiAtWorkQ), en.studyYes);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByRole('alert')).toBeInTheDocument(); // the code belongs to somebody else

    await userEvent.type(within(dialog).getByLabelText(en.studyColCode), '1');
    await userEvent.type(within(dialog).getByLabelText('Your note (no names)'), 'Tablet 3');
    await userEvent.click(await within(dialog).findByText('Answers to the cases (2)'));
    expect(within(dialog).getByText('on screen: Call the doctor')).toBeInTheDocument();
    await userEvent.selectOptions(within(dialog).getByLabelText('Case 1 · V27: Decision'), 'CallDoctor');
    await userEvent.selectOptions(within(dialog).getByLabelText('Case 1 · V27: Worry (0–10)'), '8');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(sent[1]).toEqual({ code: 'H021', note: 'Tablet 3', profile: { ...profile, aiAtWork: true } });
    expect(sent[2]).toEqual({ decision: 'CallDoctor', worry: 8, confidence: 4 }); // only the case that was changed
  });
});

describe('running the study', () => {
  it('fixes the screens the plan fixes, warns before the experts are done and counts only this version', async () => {
    server({ 'GET /api/study': () => answer(200, overview) });
    renderIn(<Researcher onOpen={() => {}} />);

    expect(await screen.findByText(/opens with the code H03/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'A + B' })).not.toBeInTheDocument();
    expect(screen.getByRole('note')).toHaveTextContent('not approved by experts yet');
    expect(screen.getByText('finished').closest('div')).toHaveTextContent('1 / 72');
    expect(screen.getByRole('row', { name: /H02/ })).toHaveTextContent('KTR-852');
    expect(screen.getByRole('row', { name: /H02/ })).toHaveTextContent('Not started');
    expect(screen.getByRole('row', { name: /OLD/ })).toHaveTextContent('older case version');
    expect(screen.getByText('http://10.0.0.5:5188/study')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'In progress' }));
    expect(screen.queryByRole('row', { name: /H01/ })).not.toBeInTheDocument();
  });

  it('opens codes for a group and prints their slips', async () => {
    const sent: unknown[] = [];
    server({
      'GET /api/study': () => answer(200, overview),
      'POST /api/study/sessions/many': (init) => {
        sent.push(JSON.parse(String(init!.body)));
        return answer(200, { opened: 6 });
      },
    });
    const print = vi.fn();
    vi.stubGlobal('print', print);
    const { container } = renderIn(<Researcher onOpen={() => {}} />);

    const count = await screen.findByLabelText('How many people?');
    await userEvent.clear(count);
    await userEvent.type(count, '6');
    await userEvent.click(screen.getByRole('button', { name: 'Create the codes' }));
    await waitFor(() => expect(sent).toEqual([{ count: 6, conditions: ['A', 'B', 'C'] }]));

    await userEvent.click(screen.getByRole('button', { name: 'Print code slips (1)' }));
    expect(print).toHaveBeenCalledTimes(1);
    expect(container.querySelector('.slips')).toHaveTextContent('KTR-852');
    expect(container.querySelector('.slips')).not.toHaveTextContent('H01');
    act(() => void fireEvent(window, new Event('afterprint')));
    expect(container.querySelector('.slips')).toBeNull();
    expect(document.body).not.toHaveClass('printing-slips');
  });

  it('says when an earlier copy holds more than is here, and which file to restore', async () => {
    server({ 'GET /api/study': () => answer(200, { ...overview, lost: { sessions: 2, experts: 1, file: 'x-yedek-eksik-1.zip' } }) });
    renderIn(<Researcher onOpen={() => {}} />);
    const warning = await screen.findByRole('alert');
    expect(warning).toHaveTextContent('2 sessions and the answers of 1 experts');
    expect(warning).toHaveTextContent('x-yedek-eksik-1.zip');
  });

  it('restores a backup and says what happened', async () => {
    server({
      'GET /api/study': () => answer(200, overview),
      'POST /api/study/backup': () => answer(200, { added: 3, updated: 1, unchanged: 2, deleted: 1, conflicts: ['H07'] }),
    });
    renderIn(<Researcher onOpen={() => {}} />);
    await userEvent.upload(await screen.findByLabelText('Restore a backup', { selector: 'input' }), new File(['zip'], 'yedek.zip', { type: 'application/zip' }));

    expect(await screen.findByText('3 sessions added, 1 completed, 2 already here.')).toBeInTheDocument();
    expect(screen.getByText(/1 sessions were deleted here before/)).toBeInTheDocument();
    expect(screen.getByText(/H07/)).toBeInTheDocument();
  });
});

describe('expert answers', () => {
  const summary: ExpertSummary = {
    needed: 3, total: 72, agreed: 1, split: 1, waiting: 70, approved: 0, locked: false,
    people: [{ expert: 'U1', years: 12, answers: 2, outdated: 1 }],
    agreement: { cases: 2, same: 0.667, kappa: 0.45, low: 0.2, high: 0.7 },
    cases: [
      { id: 'S01', booklet: 1, status: 'Agreed', answers: 3, votes: { callDoctor: 3, increaseMonitoring: 0, continueRoutine: 0 }, draft: 'CallDoctor', decision: 'CallDoctor', replacement: null, open: false, notes: [], realistic: 2, realisticAnswers: 2, sources: [{ kind: 'guideline', title: 'Sepsis guideline', url: 'https://example.org/g', year: 2024, by: 'An institute' }] },
      { id: 'S02', booklet: 1, status: 'Split', answers: 3, votes: { callDoctor: 1, increaseMonitoring: 1, continueRoutine: 1 }, draft: 'CallDoctor', decision: null, replacement: 'Y03', open: false, notes: [{ expert: 'U1', text: 'Dose missing.', needsWork: true }], realistic: 1, realisticAnswers: 3, sources: [] },
    ],
    realism: { answers: 5, yes: 3, notAnswered: 1, cases: 2, allYes: 1, mostlyNo: 1 },
    uneven: [{ booklet: 2, right: 13, wrong: 11 }],
  };

  it('says that made-up participants, not real ones, closed the last step', async () => {
    server({
      'GET /api/study': () => answer(200, { ...overview, madeUp: true }),
      'GET /api/study/experts': () => answer(200, { ...summary, locked: true }),
    });
    renderIn(<Researcher onOpen={() => {}} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Experts' }));

    expect(await screen.findByText(/made-up participants here have answered/)).toBeInTheDocument();
    expect(screen.queryByText(/Participants have started answering/)).not.toBeInTheDocument();
  });

  it('shows the agreement and the cases that wait, and applies only after the question', async () => {
    const calls = server({
      'GET /api/study': () => answer(200, overview),
      'GET /api/study/experts': () => answer(200, summary),
      'GET /api/study/cases/S02': () =>
        answer(200, {
          case: { ...view, id: 'S02', concern: null, aiAlert: null },
          concern: { level: 2, reason: 'She looks pale.', time: '02:00', by: 'Night nurse' },
          aiAlert: { level: 'High', message: 'Sepsis risk.' },
          answer: 'CallDoctor',
          spare: false,
        }),
      'POST /api/study/experts/apply': () => answer(200, { version: 'v1-uzman1', approved: 1, replaced: 1, open: 70, keptAs: 'x.json' }),
    });
    renderIn(<Researcher onOpen={() => {}} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Experts' }));

    expect(await screen.findByText('0.45')).toBeInTheDocument();
    expect(screen.getByText('moderate agreement.')).toBeInTheDocument();
    const waiting = screen.getByRole('heading', { name: 'Cases waiting for you' }).closest('section')!;
    expect(waiting).toHaveTextContent('S02');
    expect(waiting).toHaveTextContent('Spare Y03 will take its place');
    expect(waiting).not.toHaveTextContent('S01');
    expect(screen.getByText(/Booklet 2: 13 right, 11 wrong/)).toBeInTheDocument();
    expect(screen.getByText(/^3 of 5 answers are “yes”.*a blank is not a “no”/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sepsis guideline', hidden: true })).toHaveAttribute('href', 'https://example.org/g');

    await userEvent.click(within(waiting).getByRole('button', { name: 'S02' }));
    const look = await screen.findByRole('dialog', { name: 'S02' });
    expect(await within(look).findByText('She looks pale.')).toBeInTheDocument();
    expect(look).toHaveTextContent('A nurse in group B also sees this:');
    expect(look).toHaveTextContent('Sepsis risk.');
    expect(look).toHaveTextContent('The answer in the case file: Call the doctor');
    await userEvent.click(within(look).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog', { name: 'S02' })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Write agreed answers into the case file' }));
    expect(calls).not.toContain('POST /api/study/experts/apply');
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByText(/Written: version v1-uzman1, 1 approved cases, 70 still waiting/)).toBeInTheDocument();
  });

  it('names the file that could not be read', async () => {
    server({
      'GET /api/study': () => answer(200, overview),
      'GET /api/study/experts': () => answer(200, { ...summary, people: [], cases: [], agreement: null, agreed: 0, split: 0, waiting: 72 }),
      'POST /api/study/experts': () => answer(400, { type: 'urn:baton:study:not-an-expert-file' }),
    });
    renderIn(<Researcher onOpen={() => {}} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Experts' }));
    expect(await screen.findByText(/No file has been uploaded yet/)).toBeInTheDocument();
    await userEvent.upload(screen.getByLabelText('Upload answer file', { selector: 'input' }), new File(['{}'], 'x.json', { type: 'application/json' }));
    expect(await screen.findByText('x.json: it was not saved by this study’s expert form.')).toBeInTheDocument();
  });
});

describe('assumption charts', () => {
  const dot = (over: Partial<CheckPoint>): CheckPoint => ({ check: 'qq_people', panel: 'main:B', x: 0, y: 0, low: null, high: null, ...over });

  it('draws one chart per check and part, and none for what could not be computed', () => {
    const { container } = renderIn(
      <Checks
        num={(n, digits = 2) => n.toFixed(digits)}
        points={[
          ...[-1, 0, 1].map((v) => dot({ x: v, y: v * 1.1 })),
          ...[-1, 0, 1].map((v) => dot({ panel: 'main:C', x: v, y: v })),
          ...[-1, 0, 1].map((v) => dot({ check: 'differences', panel: 'useful:B|A', x: v, y: 2 + v, low: v - 0.5, high: v + 0.5 })),
          ...[1, 2].map((v) => dot({ check: 'odds_steps', panel: 'B-wrong', x: v, y: 0.5, low: 0.2, high: 1.2 })),
        ]}
      />,
    );
    expect(screen.getAllByRole('img').map((i) => i.getAttribute('aria-label'))).toEqual([
      'Person effects (Q-Q): Main model, concern',
      'Person effects (Q-Q): Main model, AI alert',
      'Paired differences: Most useful, concern − NEWS2',
      'Effect at each step (OR): Wrong concern',
    ]);
    expect(container.innerHTML).not.toMatch(/NaN|Infinity/);
  });
});

describe('what Baton is', () => {
  it('names where the score, the questionnaires and the analysis come from', () => {
    renderIn(<About overview={overview} onGo={() => undefined} />);
    const sources = screen.getByRole('heading', { name: 'Where does each part come from?' }).closest('section')!;
    for (const name of ['Royal College of Physicians', 'Brooke J', 'Demirkol D', 'Hart SG, Staveland LE', 'doi:10.1111/jocn.13476', 'doi:10.1093/jamiaopen/ooz033', 'doi:10.1186/1472-6947-12-113', 'validity does not carry over', 'Holm S']) {
      expect(within(sources).getAllByText(new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).length).toBeGreaterThan(0);
    }

    // Every part has its picture, which nobody can press, and says whether it was taken or written.
    const parts = [...sources.querySelectorAll('.proof')];
    expect(parts).toHaveLength(12);
    for (const part of parts) {
      expect(part.querySelector('.proof-picture[inert]')?.textContent).toBeTruthy();
      expect(part.querySelector('.proof-kind')?.textContent).toMatch(/Taken|Written|taken/);
    }
    expect(within(sources).queryByRole('radio')).not.toBeInTheDocument();
  });
});
