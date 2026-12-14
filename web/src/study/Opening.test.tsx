import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';
import { LanguageProvider } from '../i18n/LanguageProvider';
import { StudyApp } from './StudyApp';

const answer = (type: string) => vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({ type: `urn:baton:study:${type}` }), { status: 401, headers: { 'Content-Type': 'application/problem+json' } }));

const open = (search = '') => {
  window.history.replaceState(null, '', `/study${search}`);
  return render(
    <LanguageProvider defaultLang="en">
      <StudyApp />
    </LanguageProvider>,
  );
};

beforeEach(() => sessionStorage.clear());

// jsdom has no WebGL: these also show that the page works without the film.
test('the opening comes first, leads to the code and does not come back in the same tab', async () => {
  answer('sign-in');
  const user = userEvent.setup();
  const page = open();
  expect(screen.getByRole('heading', { name: 'Baton', level: 1 })).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Start' }));
  await waitFor(() => expect(document.querySelector('.opening')).toBeNull());
  expect(await screen.findByLabelText('Entry code')).toBeInTheDocument();

  page.unmount();
  open();
  expect(document.querySelector('.opening')).toBeNull();
});

test('the research team goes from the opening straight to its sign-in', async () => {
  answer('sign-in');
  const user = userEvent.setup();
  open();
  await waitFor(() => expect(document.querySelector('.opening-team')).not.toBeNull());
  await user.click(document.querySelector('.opening-team')!);
  expect(await screen.findByLabelText('Password')).toBeInTheDocument();
});

test('a session that is opened by its link has no opening', () => {
  answer('sign-in');
  open(`?session=${'a'.repeat(32)}`);
  expect(document.querySelector('.opening')).toBeNull();
});
