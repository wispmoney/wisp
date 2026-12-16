import {useCallback, useState} from 'react';

import {pageScroller} from '@/utils/page-scroller';

/** Whether the element given the returned ref has scrolled wholly above the page's top, or above `inset` px under it. */
export function useScrolledAbove(inset = 0) {
  const [above, setAbove] = useState(false);
  const ref = useCallback(
    (element: HTMLElement | null) => {
      if (!element) return;
      const observer = new IntersectionObserver(
        ([entry]) => setAbove(entry.boundingClientRect.bottom < (entry.rootBounds?.top ?? 0)),
        {root: pageScroller(), rootMargin: `-${inset}px 0px 0px 0px`},
      );
      observer.observe(element);
      return () => observer.disconnect();
    },
    [inset],
  );
  return [ref, above] as const;
}
