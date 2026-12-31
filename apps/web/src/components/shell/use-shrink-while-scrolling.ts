import {type RefObject, useLayoutEffect} from 'react';

import {pageScroller} from '@/utils/page-scroller';

const NEAR_TOP = 72;
const PAST_TOP = 108;
const DOWN_TO_SHRINK = 42;
const UP_TO_GROW = 32;

function shrinkWhileScrolling(nav: HTMLElement, scroller: HTMLElement) {
  let isSmall = false;
  let turnedAt = 0;
  let lastEnd = NaN;
  const place = () => {
    const end = scroller.scrollHeight - scroller.clientHeight;
    const top = Math.max(0, Math.min(scroller.scrollTop, end));
    const movedByPage = end !== lastEnd;
    if (movedByPage) turnedAt = top;
    lastEnd = end;
    return top;
  };
  const follow = () => {
    const top = place();
    turnedAt = isSmall ? Math.max(turnedAt, top) : Math.min(turnedAt, top);
    const switches = isSmall
      ? top < NEAR_TOP || turnedAt - top >= UP_TO_GROW
      : top > PAST_TOP && top - turnedAt >= DOWN_TO_SHRINK;
    if (!switches) return;
    isSmall = !isSmall;
    turnedAt = top;
    nav.toggleAttribute('data-small', isSmall);
  };
  const sizes = new ResizeObserver(place);
  for (const part of [scroller, ...scroller.children]) sizes.observe(part);
  scroller.addEventListener('scroll', follow, {passive: true});
  return () => {
    sizes.disconnect();
    scroller.removeEventListener('scroll', follow);
    nav.removeAttribute('data-small');
  };
}

export function useShrinkWhileScrolling(nav: RefObject<HTMLElement | null>, page: string) {
  useLayoutEffect(() => {
    const scroller = pageScroller();
    if (nav.current && scroller) return shrinkWhileScrolling(nav.current, scroller);
  }, [nav, page]);
}
