import { useEffect, useRef, useState } from 'react';

/** True when the browser allows motion; where it cannot say (tests), there is none. */
export const motionAllowed = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: no-preference)').matches;

/** True once the element has been on screen, so a chart far down the page draws itself when it is reached. */
export function useSeen<T extends Element>() {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (seen || !ref.current) {
      return;
    }
    const watch = new IntersectionObserver(([entry]) => {
      if (entry!.isIntersecting) {
        setSeen(true);
      }
    }, { threshold: 0.25 });
    watch.observe(ref.current);
    return () => watch.disconnect();
  }, [seen]);
  return [ref, seen || undefined] as const;
}
