import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { thingAt, useAttention } from './attention';
import type { StudyPlace } from './studyClient';

function Page({ place }: { place: StudyPlace | null }) {
  useAttention(place);
  return (
    <section>
      <h2>Sessions</h2>
      <button type="button">Members (2)</button>
      <ul>
        <li>
          <button type="button">Only Some One</button>
        </li>
      </ul>
      <p>words</p>
    </section>
  );
}

const sent: { place: string; seconds: number; rested: unknown[] }[] = [];
beforeEach(() => {
  vi.useFakeTimers();
  sent.length = 0;
  vi.stubGlobal('fetch', (_: string, init: RequestInit) => {
    sent.push(JSON.parse(init.body as string));
    return Promise.resolve(new Response(null, { status: 204 }));
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('names a button by its words, and a row only by its card', () => {
  render(<Page place={null} />);
  expect(thingAt(screen.getByText('Members (2)'))).toBe('Members');
  expect(thingAt(screen.getByText('Only Some One'))).toBe('Sessions');
  expect(thingAt(screen.getByText('words'))).toBe('Sessions');
  expect(thingAt(document.body)).toBeNull();
});

it('adds up the seconds, a passing pointer does not count, and the rest is sent when the page changes', () => {
  const { rerender } = render(<Page place="people" />);
  const button = screen.getByText('Members (2)');
  fireEvent.pointerOver(button);
  vi.advanceTimersByTime(3000);
  fireEvent.pointerOver(screen.getByText('words'));
  fireEvent.pointerOver(button); // only passed over the words
  vi.advanceTimersByTime(2000);
  fireEvent.pointerOut(button, { relatedTarget: null });
  vi.advanceTimersByTime(2000);
  rerender(<Page place="report" />);
  expect(sent).toEqual([{ place: 'people', seconds: 7, rested: [{ name: 'Members', seconds: 5, times: 2 }] }]);
});

it('stops when nobody moves: the pointer after half a minute, the page after two', () => {
  const { unmount } = render(<Page place="people" />);
  fireEvent.pointerOver(screen.getByText('Members (2)'));
  vi.advanceTimersByTime(300_000);
  unmount();
  const total = sent.reduce((n, s) => n + s.seconds, 0);
  const rested = sent.flatMap((s) => s.rested as { seconds: number; times: number }[]);
  expect(total).toBe(119);
  expect(rested.reduce((n, r) => n + r.seconds, 0)).toBe(29);
  expect(rested.reduce((n, r) => n + r.times, 0)).toBe(1);
});
