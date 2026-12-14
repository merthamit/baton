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

export const goPlace = (place: Omit<StudyPlace, 'depth'>, url?: string) =>
  window.history.pushState({ ...place, depth: placeNow().depth + 1 }, '', url);
