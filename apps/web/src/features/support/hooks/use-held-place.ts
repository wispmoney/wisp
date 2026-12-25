import {useRouter} from '@tanstack/react-router';
import {useCallback} from 'react';

import {pageScroller} from '@/utils/page-scroller';

const topOf = (element: Element) => element.getBoundingClientRect().top;

function readingEdge(scroller: HTMLElement | null) {
  const padding = getComputedStyle(scroller ?? document.documentElement).scrollPaddingTop;
  return (scroller ? topOf(scroller) : 0) + (parseFloat(padding) || 0);
}

function firstInView(content: Element, edge: number): Element {
  for (const child of content.children) {
    const {top, bottom, height} = child.getBoundingClientRect();
    if (height === 0 || bottom <= edge) continue;
    return top >= edge ? child : firstInView(child, edge);
  }
  return content;
}

export function useHeldPlace() {
  const router = useRouter();
  return useCallback(
    (content: HTMLElement | null) => {
      if (!content) return;
      const scroller = pageScroller();
      const target = scroller ?? window;
      const offsetOf = (element: Element) => topOf(element) - topOf(content);
      const look = () => {
        const element = firstInView(content, readingEdge(scroller));
        return {element, top: topOf(element), offset: offsetOf(element)};
      };
      let held = look();
      const hold = () => {
        held = look();
      };
      const keep = () => {
        const {element, top, offset} = held;
        if (element.isConnected && Math.abs(offsetOf(element) - offset) > 0.5)
          target.scrollBy(0, topOf(element) - top);
        hold();
      };
      const observer = new ResizeObserver(keep);
      for (const part of [content, ...content.querySelectorAll('section')]) observer.observe(part);
      target.addEventListener('scroll', keep, {passive: true});
      const stopFollowing = router.subscribe('onRendered', hold);
      return () => {
        observer.disconnect();
        target.removeEventListener('scroll', keep);
        stopFollowing();
      };
    },
    [router],
  );
}
