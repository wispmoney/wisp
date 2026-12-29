import {type RefObject, useLayoutEffect, useRef, useState} from 'react';

import {PINNED} from './page-marks';
import {ScrollEdge} from './scroll-edge';

const EDGES = ['top', 'bottom', 'left', 'right'] as const;
type Edge = (typeof EDGES)[number];

const ENDS_WITHIN = 1;
const CLEAR_SHARE = 0.5;

const scrolls = (view: HTMLElement) => getComputedStyle(view).overflowY !== 'visible';

const NOTHING: Record<Edge, number> = {top: 0, bottom: 0, left: 0, right: 0};

const beyond = ({
  scrollTop,
  scrollLeft,
  scrollHeight,
  scrollWidth,
  clientHeight,
  clientWidth,
}: HTMLElement): Record<Edge, number> => ({
  top: scrollTop,
  bottom: scrollHeight - clientHeight - scrollTop,
  left: scrollLeft,
  right: scrollWidth - clientWidth - scrollLeft,
});

function useHasPinned(scroller: RefObject<HTMLElement | null>) {
  const [hasPinned, setHasPinned] = useState(false);
  useLayoutEffect(() => {
    const view = scroller.current!;
    const look = () => setHasPinned(view.querySelector(`.${PINNED}`) !== null);
    look();
    const parts = new MutationObserver(look);
    parts.observe(view, {childList: true, subtree: true, attributeFilter: ['class']});
    return () => parts.disconnect();
  }, [scroller]);
  return hasPinned;
}

export function EdgeFades({scroller}: {scroller: RefObject<HTMLElement | null>}) {
  const hasPinned = useHasPinned(scroller);
  const strips = useRef<Partial<Record<Edge, HTMLSpanElement | null>>>({});
  useLayoutEffect(() => {
    const view = scroller.current!;
    const deepest = parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue('--spacing-fade'),
    );
    const mostIn = (size: number) => Math.min(deepest, (size * (1 - CLEAR_SHARE)) / 2);
    const drawn: Partial<Record<Edge, number>> = {};
    let isScroller = scrolls(view);
    const draw = () => {
      const hidden = isScroller ? beyond(view) : NOTHING;
      const most = {
        top: mostIn(view.clientHeight),
        bottom: mostIn(view.clientHeight),
        left: mostIn(view.clientWidth),
        right: mostIn(view.clientWidth),
      };
      for (const edge of EDGES) {
        const depth = hidden[edge] <= ENDS_WITHIN ? 0 : Math.min(most[edge], hidden[edge]);
        if (drawn[edge] === depth) continue;
        drawn[edge] = depth;
        const strip = strips.current[edge];
        strip?.toggleAttribute('data-on', depth > 0);
        strip?.style.setProperty('--fade-part', `${depth / deepest}`);
      }
    };
    draw();
    const sizes = new ResizeObserver(() => {
      isScroller = scrolls(view);
      draw();
    });
    const watchContent = () => {
      sizes.disconnect();
      for (const part of [view, ...view.children]) sizes.observe(part);
    };
    watchContent();
    const content = new MutationObserver(watchContent);
    content.observe(view, {childList: true});
    view.addEventListener('scroll', draw, {passive: true});
    return () => {
      sizes.disconnect();
      content.disconnect();
      view.removeEventListener('scroll', draw);
    };
  }, [scroller, hasPinned]);
  const strip = (edge: Edge) => (
    <span
      key={edge}
      ref={(strip) => {
        strips.current[edge] = strip;
      }}
      aria-hidden
      data-edge-fade={edge}
      className='edge-fade'
    />
  );
  return (
    <>
      {hasPinned ? <ScrollEdge isAlsoWide scrollerOf={() => scroller.current} /> : strip('top')}
      {strip('bottom')}
      {strip('left')}
      {strip('right')}
    </>
  );
}
