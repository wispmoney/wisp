import {useSyncExternalStore} from 'react';

import {guardsOpened} from '@/utils/double-press';

const PINNED = 'pinned-paper';

export const pinnedIn = (scroller: Element) => scroller.getElementsByClassName(PINNED);
export const isInPinned = (part: Element) => part.closest(`.${PINNED}`) !== null;

const LOW_WINDOW = '(height < 300px)';

export const isPinning = (part: Element) => {
  const {position, top} = getComputedStyle(part);
  return position === 'sticky' && top !== 'auto';
};
export const hasPinning = (parts: HTMLCollection) =>
  parts.length > 0 && (!window.matchMedia(LOW_WINDOW).matches || [...parts].some(isPinning));

function holds(onChange: (isHeld: boolean) => void) {
  let holders = 0;
  const change = (by: 1 | -1) => {
    holders += by;
    onChange(holders > 0);
  };
  return () => {
    change(1);
    return () => change(-1);
  };
}

export const marksSelecting = holds((isSelecting) =>
  document.documentElement.toggleAttribute('data-selecting', isSelecting),
);

export const marksDockless = holds((isDockless) =>
  document.documentElement.toggleAttribute('data-dockless', isDockless),
);

let isLayerOpen = false;
const layerListeners = new Set<() => void>();

const pressesOverLayer = new WeakSet<Event>();
const notePress = (event: Event) => void pressesOverLayer.add(event);

export const wasPressedOverLayer = (press: Event) => pressesOverLayer.has(press);

const holdsLayerOpen = holds((isOpen) => {
  isLayerOpen = isOpen;
  if (isOpen) window.addEventListener('pointerdown', notePress, true);
  else window.removeEventListener('pointerdown', notePress, true);
  layerListeners.forEach((listener) => listener());
});

export function marksLayerOpen(layer: Element | null) {
  guardsOpened(layer);
  return holdsLayerOpen();
}

const followLayers = (listener: () => void) => {
  layerListeners.add(listener);
  return () => void layerListeners.delete(listener);
};

export const useLayerOpen = () => useSyncExternalStore(followLayers, () => isLayerOpen);

const marksFootCovers = (covers: boolean) =>
  document.documentElement.toggleAttribute('data-foot-covers', covers);

function overlaps(content: Element, foot: HTMLElement) {
  const under = content.getBoundingClientRect();
  const over = foot.getBoundingClientRect();
  return under.bottom > over.top + 1 && under.right > over.left && under.left < over.right;
}

export function marksWhatFootCovers(foot: HTMLElement | null) {
  if (!foot) return;
  const scroller = foot.closest<HTMLElement>('[data-page-scroller]')!;
  const mark = () => {
    const covers = [...foot.parentElement!.children].some(
      (part) => part !== foot && overlaps(part, foot),
    );
    foot.toggleAttribute('data-covers', covers);
    marksFootCovers(covers);
  };
  const followScroll = () => {
    foot.toggleAttribute('data-scrolled', true);
    mark();
  };
  mark();
  const sizes = new ResizeObserver(mark);
  for (const part of [foot, foot.parentElement!, scroller]) sizes.observe(part);
  scroller.addEventListener('scroll', followScroll, {passive: true});
  return () => {
    sizes.disconnect();
    scroller.removeEventListener('scroll', followScroll);
    marksFootCovers(false);
  };
}

const pageFeet = new Map<HTMLElement, {shownPart: number}>();

export const isInPinnedFoot = (element: Element) =>
  [...pageFeet.keys()].some(
    (foot) => foot.contains(element) && getComputedStyle(foot).position === 'sticky',
  );

const EVERY_TWENTIETH = Array.from({length: 21}, (_, step) => step / 20);
let footViews: IntersectionObserver | undefined;
let footSizes: ResizeObserver | undefined;

function measureFeet() {
  const root = document.documentElement;
  const shown = [...pageFeet].filter(([, {shownPart}]) => shownPart > 0);
  const height = shown.reduce((sum, [foot, {shownPart}]) => sum + foot.offsetHeight * shownPart, 0);
  const bottoms = shown.map(([foot]) => parseFloat(getComputedStyle(foot).bottom) || 0);
  const below = bottoms.length > 0 ? Math.min(...bottoms) : 0;
  root.toggleAttribute('data-page-foot', pageFeet.size > 0);
  root.style.setProperty('--page-foot', `${height + below}px`);
}

function followViews(changes: IntersectionObserverEntry[]) {
  for (const {target, intersectionRatio} of changes)
    if (pageFeet.has(target as HTMLElement))
      pageFeet.set(target as HTMLElement, {shownPart: intersectionRatio});
  measureFeet();
}

export function marksPageFoot(foot: HTMLElement | null) {
  if (!foot) return;
  footSizes ??= new ResizeObserver(measureFeet);
  footViews ??= new IntersectionObserver(followViews, {threshold: EVERY_TWENTIETH});
  pageFeet.set(foot, {shownPart: 1});
  footSizes.observe(foot);
  footViews.observe(foot);
  measureFeet();
  return () => {
    pageFeet.delete(foot);
    footSizes?.unobserve(foot);
    footViews?.unobserve(foot);
    measureFeet();
  };
}
