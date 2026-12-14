import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { LanguageProvider } from '../i18n/LanguageProvider';
import { StudyApp } from './StudyApp';

const answer = (type: string) => vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({ type: `urn:baton:study:${type}` }), { status: 401, headers: { 'Content-Type': 'application/problem+json' } }));

const page = () =>
  render(
    <LanguageProvider defaultLang="en">
      <StudyApp />
    </LanguageProvider>,
  );

/** Somebody comes by the address. */
const open = (search = '') => {
  window.history.replaceState(null, '', `/study${search}`);
  return page();
};

// jsdom has no WebGL: these also show that the page works without the film.
test('the opening comes first, leads to the code and comes again with the address, not with a reload', async () => {
  answer('sign-in');
  const user = userEvent.setup();
  const first = open();
  expect(screen.getByRole('heading', { name: 'Baton', level: 1 })).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Start' }));
  await waitFor(() => expect(document.querySelector('.opening')).toBeNull());
  expect(await screen.findByLabelText('Entry code')).toBeInTheDocument();

  first.unmount();
  const reloaded = page();
  expect(document.querySelector('.opening')).toBeNull();

  reloaded.unmount();
  open();
  expect(document.querySelector('.opening')).not.toBeNull();
});

test('the research team goes from the opening straight to its sign-in', async () => {
  answer('sign-in');
  const user = userEvent.setup();
  open();
  await waitFor(() => expect(document.querySelector('.opening-team')).not.toBeNull());
  await user.click(document.querySelector('.opening-team')!);
  expect(await screen.findByLabelText('Password')).toBeInTheDocument();
});

test('somebody new finds the registration in the opening; a desk has none', async () => {
  answer('sign-in');
  const user = userEvent.setup();
  const first = open();
  await waitFor(() => expect(document.querySelectorAll('.opening-team')).toHaveLength(2));
  await user.click(document.querySelectorAll('.opening-team')[1]!);
  expect(await screen.findByLabelText('New password again')).toBeInTheDocument();

  first.unmount();
  answer('desk-sign-in');
  open();
  await screen.findAllByRole('button', { name: 'Research team sign-in' });
  expect(screen.queryByRole('button', { name: 'Register' })).not.toBeInTheDocument();
});

test('Back goes through the pages and ends at the opening, with the button and with the browser', async () => {
  answer('sign-in');
  const user = userEvent.setup();
  open();
  await waitFor(() => expect(document.querySelectorAll('.opening-team')).toHaveLength(2));
  await user.click(document.querySelectorAll('.opening-team')[1]!);
  expect(await screen.findByLabelText('New password again')).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Back' }));
  await waitFor(() => expect(document.querySelector('.opening')).not.toBeNull());
  await user.click(document.querySelector('.opening-go')!);
  await waitFor(() => expect(document.querySelector('.opening')).toBeNull());
  expect(await screen.findByLabelText('Entry code')).toBeInTheDocument(); // the code page, not the registration of before
  window.history.back();
  await waitFor(() => expect(document.querySelector('.opening')).not.toBeNull());
});

test('Back on the first page of a tab leads to the opening, never out of the site', async () => {
  answer('sign-in');
  const user = userEvent.setup();
  window.history.replaceState({ inside: true, depth: 0 }, '', '/study');
  page();
  await user.click(await screen.findByRole('button', { name: 'Back' }));
  expect(document.querySelector('.opening')).not.toBeNull();
});

test('the same address typed again starts at the opening, though the browser still knows the place of before', () => {
  answer('sign-in');
  const entries = vi.spyOn(performance, 'getEntriesByType').mockReturnValue([{ type: 'navigate' } as unknown as PerformanceEntry]);
  window.history.replaceState({ inside: true, depth: 2 }, '', '/study');
  page();
  expect(document.querySelector('.opening')).not.toBeNull();
  expect(window.history.state).toEqual({ inside: false, depth: 2 });
  entries.mockRestore();
});

test('a session that is opened by its link has no opening', () => {
  answer('sign-in');
  open(`?session=${'a'.repeat(32)}`);
  expect(document.querySelector('.opening')).toBeNull();
});
