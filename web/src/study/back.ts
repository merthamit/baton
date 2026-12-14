/**
 * The browser's own back button walks through the pages of /study: opening, code page or sign-in, the researcher's tabs.
 * Each step is an entry in the history that says what it shows.
 */
export interface StudyPlace {
  /** Past the opening. */
  inside: boolean;
  /** A tab of the researcher's screen. */
  tab?: string;
  /** Steps made here, so that the page's Back button never leaves the site. */
  depth: number;
}

export const placeNow = (): StudyPlace => ({ inside: true, depth: 0, ...(window.history.state as Partial<StudyPlace> | null) });

/**
 * Whoever comes by the address starts at the opening. A reload and the browser's back button go on where they were. The same
 * address typed again keeps the state of before, so the state alone does not tell.
 */
export const comesByAddress = () =>
  window.history.state === null || (performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined)?.type === 'navigate';

export const goPlace = (place: Omit<StudyPlace, 'depth'>, url?: string) =>
  window.history.pushState({ ...place, depth: placeNow().depth + 1 }, '', url);
