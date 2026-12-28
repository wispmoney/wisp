import {useEffect, useEffectEvent, useRef} from 'react';

import {useWide} from './use-wide';

const DEPTH = 24;
const TOUCHING = 2;
const FOCUS_RING = 4;

type Edge = {at: number; depth: number};
type Edges = {under: Edge; over: Edge};

const within = (depth: number) => Math.min(DEPTH, Math.max(0, depth));
const isShown = (bar: Element) => getComputedStyle(bar).opacity !== '0';

function edgesOf(scroller: HTMLElement): Edges {
  const {top} = scroller.getBoundingClientRect();
  const none = {at: top, depth: 0};
  if (scroller.scrollTop <= 0) return {under: none, over: none};
  const bars = [...scroller.getElementsByClassName('pinned-paper')].map((bar) => ({
    bar,
    box: bar.getBoundingClientRect(),
  }));
  let bottom = top;
  let slid = scroller.scrollTop;
  for (;;) {
    const next = bars.find(
      ({bar, box}) => box.top <= bottom + 1 && box.bottom > bottom + 1 && isShown(bar),
    );
    if (!next) return {under: {at: bottom, depth: within(slid)}, over: none};
    const pushed = bottom - next.box.top;
    if (pushed > TOUCHING) {
      const depth = within(Math.min(pushed, next.box.bottom - bottom));
      return {under: none, over: {at: bottom, depth}};
    }
    bottom = next.box.bottom;
    const content = next.bar.nextElementSibling;
    slid = content ? bottom - content.getBoundingClientRect().top : DEPTH;
  }
}

function draw(element: HTMLElement | null, {at, depth}: Edge) {
  if (!element) return;
  const host = element.offsetParent?.getBoundingClientRect().top ?? 0;
  element.toggleAttribute('data-on', depth > 0);
  element.style.translate = `0 ${at - host}px`;
  element.style.scale = `1 ${depth / DEPTH}`;
}

export function ScrollEdge({scrollerOf}: {scrollerOf: () => HTMLElement | null}) {
  const wide = useWide();
  const under = useRef<HTMLDivElement>(null);
  const over = useRef<HTMLDivElement>(null);
  const find = useEffectEvent(scrollerOf);
  useEffect(() => {
    const scroller = wide ? null : find();
    if (!scroller) return;
    const isDrawn = () => Boolean(under.current?.offsetParent);
    let frame = 0;
    const place = () => {
      frame = 0;
      if (!isDrawn()) return;
      const edges = edgesOf(scroller);
      draw(under.current, edges.under);
      draw(over.current, edges.over);
    };
    const ask = () => {
      frame ||= requestAnimationFrame(place);
    };
    const keepFocusClear = ({key, target}: KeyboardEvent) => {
      if (!isDrawn()) return;
      if (key !== 'Tab' || !(target instanceof Element) || target.closest('.pinned-paper')) return;
      const {under, over} = edgesOf(scroller);
      const clear = Math.max(under.at, over.at) + DEPTH + FOCUS_RING;
      const {top, height} = target.getBoundingClientRect();
      if (top < clear && height < scroller.clientHeight / 2) scroller.scrollBy(0, top - clear);
    };
    const sizes = new ResizeObserver(ask);
    for (const watched of [scroller, ...scroller.children]) sizes.observe(watched);
    scroller.addEventListener('scroll', ask, {passive: true});
    scroller.addEventListener('keyup', keepFocusClear);
    place();
    return () => {
      cancelAnimationFrame(frame);
      sizes.disconnect();
      scroller.removeEventListener('scroll', ask);
      scroller.removeEventListener('keyup', keepFocusClear);
    };
  }, [wide]);
  return (
    <>
      <div ref={under} aria-hidden data-scroll-edge='under' className='scroll-edge z-5' />
      <div ref={over} aria-hidden data-scroll-edge='over' className='scroll-edge z-15' />
    </>
  );
}
