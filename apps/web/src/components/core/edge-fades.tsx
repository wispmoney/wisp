import {type RefObject, useLayoutEffect, useRef} from 'react';

import {hasPinning, pinnedIn} from './page-marks';
import {ScrollEdge} from './scroll-edge';

const EDGES = ['top', 'bottom', 'left', 'right'] as const;
type Edge = (typeof EDGES)[number];

const ENDS_WITHIN = 1;
const CLEAR_SHARE = 0.5;
const FRAMES_TO_SCROLL = 3;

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

export function EdgeFades({scroller}: {scroller: RefObject<HTMLElement | null>}) {
  const strips = useRef<Partial<Record<Edge, HTMLSpanElement | null>>>({});
  useLayoutEffect(() => {
    const view = scroller.current!;
    const deepest = parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue('--spacing-fade'),
    );
    const mostIn = (size: number) => Math.min(deepest, (size * (1 - CLEAR_SHARE)) / 2);
    const drawn: Partial<Record<Edge, number>> = {};
    let isScroller = scrolls(view);
    const pinned = pinnedIn(view);
    const draw = () => {
      const hidden = isScroller ? beyond(view) : {...NOTHING};
      if (hidden.top > 0 && hasPinning(pinned)) hidden.top = 0;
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
    let frame = 0;
    const drawNextFrames = () => {
      cancelAnimationFrame(frame);
      let left = FRAMES_TO_SCROLL;
      const next = () => {
        draw();
        left -= 1;
        if (left > 0) frame = requestAnimationFrame(next);
      };
      frame = requestAnimationFrame(next);
    };
    const lookAgain = () => {
      isScroller = scrolls(view);
      draw();
    };
    const sizes = new ResizeObserver(lookAgain);
    const watchContent = () => {
      sizes.disconnect();
      for (const part of [view, ...view.children]) sizes.observe(part);
    };
    watchContent();
    const content = new MutationObserver(watchContent);
    content.observe(view, {childList: true});
    view.addEventListener('scroll', draw, {passive: true});
    // WebKit: reports a scroll that moving the focus caused up to a quarter of a second late.
    view.addEventListener('focusin', drawNextFrames);
    view.addEventListener('keyup', drawNextFrames);
    window.addEventListener('resize', lookAgain);
    return () => {
      sizes.disconnect();
      content.disconnect();
      cancelAnimationFrame(frame);
      view.removeEventListener('scroll', draw);
      view.removeEventListener('focusin', drawNextFrames);
      view.removeEventListener('keyup', drawNextFrames);
      window.removeEventListener('resize', lookAgain);
    };
  }, [scroller]);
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
      <ScrollEdge isAlsoWide scrollerOf={() => scroller.current} />
      {strip('top')}
      {strip('bottom')}
      {strip('left')}
      {strip('right')}
    </>
  );
}
