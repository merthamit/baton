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

/** The depth of the entry on screen, to tell which way the browser went when it walks the history. */
let shown = placeNow().depth;

export const goPlace = (place: Omit<StudyPlace, 'depth'>, url?: string) => {
  window.history.pushState({ ...place, depth: placeNow().depth + 1 }, '', url);
  shown = placeNow().depth;
};

/** After the browser moved in its history: -1 back, 1 forward, 0 unknown. Remembers the new entry. */
export const wentWhere = (): -1 | 0 | 1 => {
  const depth = placeNow().depth;
  const way = depth < shown ? -1 : depth > shown ? 1 : 0;
  shown = depth;
  return way;
};
