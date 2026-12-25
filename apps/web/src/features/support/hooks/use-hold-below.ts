import {useCallback} from 'react';

import {pageScroller} from '@/utils/page-scroller';

export function useHoldBelow() {
  return useCallback((place: HTMLElement | null) => {
    if (!place) return;
    let {width, height} = place.getBoundingClientRect();
    const observer = new ResizeObserver(() => {
      const box = place.getBoundingClientRect();
      const grown = box.width === width ? box.height - height : 0;
      ({width, height} = box);
      const scroller = pageScroller();
      const isAbove = box.top < (scroller?.getBoundingClientRect().top ?? 0);
      if (grown && isAbove) (scroller ?? window).scrollBy(0, grown);
    });
    observer.observe(place);
    return () => observer.disconnect();
  }, []);
}
