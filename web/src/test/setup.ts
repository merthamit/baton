import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach } from 'vitest';

// The opening has its own test; everywhere else the page starts behind it.
beforeEach(() => {
  window.history.replaceState({ inside: true, depth: 0 }, '');
  try {
    localStorage.setItem('baton.aboutRead', 'yes'); // not the first visit, which starts on "What is Baton?"
  } catch {
    // no storage in this test
  }
});

afterEach(() => {
  cleanup();
  try {
    localStorage.clear();
    sessionStorage.clear(); // what a tablet's tab remembers, such as the sessions left in it
  } catch {
    // storage may be unavailable in a test that replaces it
  }
});
