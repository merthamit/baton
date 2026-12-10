import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderIn } from '../test/render';
import { point } from '../fixtures';
import { CaseScreen } from './CaseScreen';
import { Participant } from './Participant';
import { Researcher } from './Researcher';
import { Questionnaires } from './Questionnaires';
import type { CaseView, StudyOverview, StudySessionView } from './studyClient';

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

const session = (overrides: Partial<StudySessionView> = {}): StudySessionView => ({
  sessionId: 's1',
  status: 'InProgress',
  consented: false,
  answered: 0,
  total: 2,
  consent: 'All patients are made up.',
  practice: { ...plain, id: 'P1' },
  glossary: [],
  trials: [
    { index: 0, case: withConcern },
    { index: 1, case: plain },
  ],
  sus: Array.from({ length: 10 }, (_, i) => `Statement ${i + 1}`),
  tlx: ['mental', 'physical', 'temporal', 'performance', 'effort', 'frustration'].map((key) => ({ key, label: `Label ${key}`, low: 'Low', high: 'High' })),
  ...overrides,
});

describe('case screen', () => {
  it('shows NEWS2 from the engine and no cue in condition A', () => {
    renderIn(<CaseScreen view={plain} heading="Case 1 of 12" onSubmit={async () => null} />);

    expect(screen.getByText('67 years · woman')).toBeInTheDocument();
    expect(screen.getByLabelText('Latest NEWS2')).toHaveTextContent('7');
    expect(screen.getByLabelText('Latest NEWS2')).toHaveTextContent('High');
    expect(screen.queryByText('Previous nurse’s concern')).not.toBeInTheDocument();
    expect(screen.queryByText('AI alert')).not.toBeInTheDocument();
  });

  it('shows the colleague’s concern in words, with its time and who', () => {
    renderIn(<CaseScreen view={withConcern} heading="Case 1 of 12" onSubmit={async () => null} />);

    const cue = screen.getByRole('region', { name: 'Previous nurse’s concern' });
    expect(within(cue).getByText('Serious concern')).toBeInTheDocument();
    expect(within(cue).getByText('Pale, drain filling fast.')).toBeInTheDocument();
    expect(within(cue).getByText('01:30 · Night nurse')).toBeInTheDocument();
  });

  it('labels the AI alert as decision support that can be wrong', () => {
    renderIn(<CaseScreen view={withAi} heading="Case 1 of 12" onSubmit={async () => null} />);

    const cue = screen.getByRole('region', { name: 'AI alert' });
    expect(within(cue).getByText('High risk')).toBeInTheDocument();
    expect(within(cue).getByText('Decision support. It can be wrong.')).toBeInTheDocument();
  });

  it('needs a decision and a confidence, then sends them with the decision time', async () => {
    const onSubmit = vi.fn(async () => null);
    renderIn(<CaseScreen view={plain} heading="Case 1 of 12" onSubmit={onSubmit} />);
    const next = screen.getByRole('button', { name: 'Save and continue' });
    expect(next).toBeDisabled();

    await userEvent.click(screen.getByRole('radio', { name: 'Call the doctor' }));
    expect(next).toBeDisabled();
    await userEvent.click(screen.getByRole('radio', { name: /Quite sure/ }));
    await userEvent.click(next);

    expect(onSubmit).toHaveBeenCalledTimes(1);
    const [decision, confidence, rtMs] = onSubmit.mock.calls[0] as unknown as [string, number, number];
    expect(decision).toBe('CallDoctor');
    expect(confidence).toBe(4);
    expect(rtMs).toBeGreaterThanOrEqual(0);
    expect(Number.isInteger(rtMs)).toBe(true);
  });

  it('keeps the choices and says so when saving fails', async () => {
    renderIn(<CaseScreen view={plain} heading="Case 1 of 12" onSubmit={async () => 'Could not save.'} />);

    await userEvent.click(screen.getByRole('radio', { name: 'Measure more often' }));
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

    expect(screen.getByRole('button', { name: 'idrar yolu enfeksiyonunun' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'KOAH' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'KOAH alevlenmesi' }));
    expect(screen.getByText('Belirtilerin artması.')).toBeInTheDocument();
  });

  it('closes on Escape', async () => {
    renderIn(<CaseScreen view={view} glossary={glossary} heading="Vaka 1" onSubmit={async () => null} />, 'tr');
    await userEvent.click(screen.getByRole('button', { name: 'KOAH alevlenmesi' }));
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByText('Belirtilerin artması.')).not.toBeInTheDocument();
  });
});

describe('participant flow', () => {
  it('goes from consent through practice to the first case and records the answer', async () => {
    const posts: string[] = [];
    let view = session();
    route({
      '/api/study/sessions/s1/consent': (_, init) => {
        posts.push(`consent ${String(init?.body)}`);
        view = session({ consented: true });
        return respond(204);
      },
      '/api/study/sessions/s1/answers': (_, init) => {
        posts.push(`answer ${String(init?.body)}`);
        view = session({ consented: true, answered: 1 });
        return respond(204);
      },
      '/api/study/sessions/s1': () => respond(200, view),
    });
    renderIn(<Participant sessionId="s1" />);

    expect(await screen.findByText('All patients are made up.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'I agree to take part' }));

    expect(await screen.findByRole('heading', { name: 'Practice case' })).toBeInTheDocument();
    expect(screen.getByText('This one is for practice: it is not recorded.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: 'Continue as planned' }));
    await userEvent.click(screen.getByRole('radio', { name: /Completely sure/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Start the cases' }));
    expect(posts).toEqual(['consent {"agreed":true}']); // practice is never sent

    expect(await screen.findByRole('heading', { name: 'Case 1 of 2' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Previous nurse’s concern' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: 'Call the doctor' }));
    await userEvent.click(screen.getByRole('radio', { name: /Slightly sure/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Save and continue' }));

    expect(await screen.findByRole('heading', { name: 'Case 2 of 2' })).toBeInTheDocument();
    expect(posts[1]).toMatch(/^answer \{"trialIndex":0,"decision":"CallDoctor","confidence":2,"rtMs":\d+\}$/);
  });

  it('after a reload picks up at the next unanswered case without practice', async () => {
    route({ '/api/study/sessions/s1': () => respond(200, session({ consented: true, answered: 1 })) });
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

describe('questionnaires', () => {
  it('needs every SUS answer and every slider moved before finishing', async () => {
    const onSubmit = vi.fn(async () => null);
    renderIn(<Questionnaires sus={session().sus} tlx={session().tlx} onSubmit={onSubmit} />);

    await userEvent.click(screen.getByRole('button', { name: 'Finish' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Please answer every item.');
    expect(onSubmit).not.toHaveBeenCalled();

    for (let i = 1; i <= 10; i++) {
      const item = screen.getByRole('radiogroup', { name: `${i}. Statement ${i}` });
      await userEvent.click(within(item).getByRole('radio', { name: i % 2 ? 'Agree' : 'Disagree' }));
    }
    for (const slider of screen.getAllByRole('slider')) {
      fireEvent.change(slider, { target: { value: '55' } });
    }
    await userEvent.click(screen.getByRole('button', { name: 'Finish' }));

    expect(onSubmit).toHaveBeenCalledWith([4, 2, 4, 2, 4, 2, 4, 2, 4, 2], { mental: 55, physical: 55, temporal: 55, performance: 55, effort: 55, frustration: 55 });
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
    await userEvent.click(screen.getByRole('button', { name: 'Finish' }));

    expect(onSubmit).toHaveBeenCalledWith([3, 3, 3, 3, 3, 3, 3, 3, 3, 3], { mental: 50, physical: 50, temporal: 50, performance: 50, effort: 50, frustration: 50 });
  });
});

describe('researcher screen', () => {
  const overview: StudyOverview = {
    studyId: 'baton-sample',
    version: 'sample-1',
    caseCount: 3,
    offersAi: true,
    sessions: [{ id: 'old', participant: 'H01', conditionSet: 'AB', startedAt: '2027-03-01T09:00:00Z', answered: 3, total: 3, status: 'Completed' }],
  };

  it('starts a participant and opens their session', async () => {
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

    expect(await screen.findByText('Case file baton-sample · version sample-1 · 3 cases')).toBeInTheDocument();
    expect(screen.getByRole('row', { name: /H01/ })).toHaveTextContent('Completed');
    await userEvent.type(screen.getByLabelText('Participant code'), 'H02');
    await userEvent.click(screen.getByRole('button', { name: 'A + B + C' }));
    await userEvent.click(screen.getByRole('button', { name: 'Start session' }));

    await waitFor(() => expect(onOpen).toHaveBeenCalledWith('new1'));
    expect(posts).toEqual(['{"participant":"H02","conditions":["A","B","C"]}']);
  });

  it('explains a code already in use', async () => {
    route({
      'POST /api/study/sessions': () => respond(409, { title: 'Study step refused', type: 'urn:baton:study:code-taken' }),
      '/api/study': () => respond(200, overview),
    });
    renderIn(<Researcher onOpen={() => {}} />);

    await userEvent.type(await screen.findByLabelText('Participant code'), 'H01');
    await userEvent.click(screen.getByRole('button', { name: 'Start session' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('This code is already used.');
  });

  it('offers the CSV download', async () => {
    route({ '/api/study': () => respond(200, overview) });
    renderIn(<Researcher onOpen={() => {}} />);

    expect(await screen.findByRole('link', { name: 'Download CSV' })).toHaveAttribute('href', '/api/study/export.csv');
  });
});
