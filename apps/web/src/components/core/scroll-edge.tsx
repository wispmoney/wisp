import {useEffect, useEffectEvent, useRef} from 'react';

import {hasPinning, isInPinned, isPinning, pinnedIn} from './page-marks';
import {useWide} from './use-wide';

const PUT_AWAY = 'data-put-away';
const TOUCHING = 2;
const FOCUS_RING = 4;
const PASSES = 3;

const fadeDepth = () =>
  parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--spacing-fade'));

type Edge = {at: number; depth: number};
type Edges = {under: Edge; over: Edge};
const NO_EDGES: Edges = {under: {at: 0, depth: 0}, over: {at: 0, depth: 0}};
type Bar = {bar: Element; box: DOMRect; pin: number};

const isPinned = ({bar}: Bar) => !bar.hasAttribute(PUT_AWAY) && isPinning(bar);

function contentAfter(bar: Element) {
  let next = bar.nextElementSibling;
  while (next && next.getClientRects().length === 0) next = next.nextElementSibling;
  return next;
}

function pinnedBars(scroller: HTMLElement, top: number) {
  const all = pinnedIn(scroller);
  const barAt = (index: number): Bar | null => {
    const bar = all.item(index);
    if (!bar) return null;
    const pin = top + parseFloat(getComputedStyle(bar).top);
    return {bar, box: bar.getBoundingClientRect(), pin};
  };
  const isGone = ({box}: Bar) => box.bottom <= top;
  let [reached, below] = [0, all.length];
  while (reached < below) {
    const middle = (reached + below) >> 1;
    const bar = barAt(middle);
    if (!bar || bar.box.top > bar.pin + 1) below = middle;
    else reached = middle + 1;
  }
  const near: Bar[] = [];
  let first = 0;
  for (; first < below; first++) {
    const bar = barAt(first);
    if (!bar || isGone(bar)) break;
    near.push(bar);
  }
  for (let last = below - 1; last > first; last--) {
    const bar = barAt(last);
    if (!bar || isGone(bar)) break;
    near.push(bar);
  }
  return near.filter(isPinned).sort((a, b) => a.pin - b.pin);
}

function edgesOf(scroller: HTMLElement, most: number): Edges {
  const {top} = scroller.getBoundingClientRect();
  const {scrollTop} = scroller;
  const none = {at: top, depth: 0};
  if (scrollTop <= 0) return {under: none, over: none};
  const within = (depth: number) => Math.min(most, Math.max(0, depth));
  let bottom = top;
  let slid = scrollTop;
  for (const {bar, box, pin} of pinnedBars(scroller, top)) {
    if (box.bottom <= bottom + 1) continue;
    const pushed = pin - box.top;
    if (pushed > TOUCHING) {
      const depth = within(Math.min(pushed, box.bottom - bottom));
      return {under: none, over: {at: bottom, depth}};
    }
    bottom = box.bottom;
    const content = contentAfter(bar);
    slid = content ? bottom - content.getBoundingClientRect().top : scrollTop;
  }
  return {under: {at: bottom, depth: within(slid)}, over: none};
}

function draw(element: HTMLElement | null, {at, depth}: Edge, most: number) {
  if (!element) return;
  const host = element.offsetParent?.getBoundingClientRect().top ?? 0;
  element.toggleAttribute('data-on', depth > 0);
  element.style.translate = `0 ${at - host}px`;
  element.style.scale = `1 ${depth / most}`;
}

type ScrollEdgeProps = {scrollerOf: () => HTMLElement | null; isAlsoWide?: boolean};

export function ScrollEdge({scrollerOf, isAlsoWide = false}: ScrollEdgeProps) {
  const wide = useWide();
  const isOff = wide && !isAlsoWide;
  const look = isAlsoWide ? 'also-wide scroll-edge' : 'scroll-edge';
  const under = useRef<HTMLDivElement>(null);
  const over = useRef<HTMLDivElement>(null);
  const find = useEffectEvent(scrollerOf);
  useEffect(() => {
    const scroller = isOff ? null : find();
    if (!scroller) return;
    const isDrawn = () => Boolean(under.current?.offsetParent);
    const pinned = pinnedIn(scroller);
    const drawsEdge = () => !isAlsoWide || hasPinning(pinned);
    const most = fadeDepth();
    let frame = 0;
    const place = () => {
      frame = 0;
      if (!isDrawn()) return;
      const edges = drawsEdge() ? edgesOf(scroller, most) : NO_EDGES;
      draw(under.current, edges.under, most);
      draw(over.current, edges.over, most);
    };
    const ask = () => {
      frame ||= requestAnimationFrame(place);
    };
    let pressedOn: Node | null = null;
    const keepPressed = ({target}: KeyboardEvent) => {
      pressedOn = target as Node;
    };
    const clearFocusOfFade = ({key, target}: KeyboardEvent) => {
      const hasMoved = key === 'Tab' || (target !== pressedOn && scroller.contains(pressedOn));
      if (!hasMoved || !(target instanceof Element)) return;
      pressedOn = target;
      if (!isDrawn() || !drawsEdge() || isInPinned(target)) return;
      for (let pass = 0; pass < PASSES; pass++) {
        const {under, over} = edgesOf(scroller, most);
        const clear = Math.max(under.at, over.at) + most + FOCUS_RING;
        const {top, height} = target.getBoundingClientRect();
        if (top >= clear || height >= scroller.clientHeight / 2) break;
        scroller.scrollBy(0, top - clear);
      }
      place();
    };
    const sizes = new ResizeObserver(ask);
    for (const watched of [scroller, ...scroller.children]) sizes.observe(watched);
    const bars = new MutationObserver(ask);
    bars.observe(scroller, {subtree: true, attributeFilter: [PUT_AWAY]});
    scroller.addEventListener('scroll', ask, {passive: true});
    window.addEventListener('resize', ask);
    document.addEventListener('keydown', keepPressed, {capture: true});
    scroller.addEventListener('keyup', clearFocusOfFade);
    place();
    return () => {
      cancelAnimationFrame(frame);
      sizes.disconnect();
      bars.disconnect();
      scroller.removeEventListener('scroll', ask);
      window.removeEventListener('resize', ask);
      document.removeEventListener('keydown', keepPressed, {capture: true});
      scroller.removeEventListener('keyup', clearFocusOfFade);
    };
  }, [isOff, isAlsoWide]);
  return (
    <>
      <div ref={under} aria-hidden data-scroll-edge='under' className={`${look} z-5`} />
      <div ref={over} aria-hidden data-scroll-edge='over' className={`${look} z-15`} />
    </>
  );
}
