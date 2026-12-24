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
  const follow = () => {
    const end = scroller.scrollHeight - scroller.clientHeight;
    const top = Math.max(0, Math.min(scroller.scrollTop, end));
    const movedByPage = end !== lastEnd;
    if (movedByPage) turnedAt = top;
    else turnedAt = isSmall ? Math.max(turnedAt, top) : Math.min(turnedAt, top);
    lastEnd = end;
    const switches = isSmall
      ? top < NEAR_TOP || turnedAt - top >= UP_TO_GROW
      : top > PAST_TOP && top - turnedAt >= DOWN_TO_SHRINK;
    if (!switches) return;
    isSmall = !isSmall;
    turnedAt = top;
    nav.toggleAttribute('data-small', isSmall);
  };
  scroller.addEventListener('scroll', follow, {passive: true});
  return () => {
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
