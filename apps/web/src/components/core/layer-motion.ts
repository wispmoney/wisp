import {useCallback, useLayoutEffect, useRef} from 'react';

import {isMotionReduced} from '@/utils/vibration';

import {marksLayerOpen} from './page-marks';

export const SHADE =
  'shade z-40 transition-opacity duration-enter ease-settle data-ending-style:opacity-0 motion-safe:data-starting-style:opacity-0';
// Base UI: a finger moves the sheet by its `transform`, which only another `transform` takes over on release.
export const SLIDES_UP =
  'transition-transform duration-enter ease-settle data-ending-style:transform-[translateY(100%)] motion-safe:data-starting-style:transform-[translateY(100%)]';
export const FADES =
  'transition-[opacity,translate] duration-enter ease-settle data-ending-style:opacity-0 motion-safe:data-starting-style:opacity-0';

const isGone = (popup: HTMLElement) =>
  popup.matches('[data-closed]') && popup.getAnimations().length === 0;

const MOVING = '.shade, [data-layer]';
const MOVED_BY = ['transform', 'translate', 'scale', 'opacity'] as const;

const leaving = new Set<HTMLElement>();

function forget(copy: HTMLElement) {
  leaving.delete(copy);
  copy.remove();
}

function copyOf(portal: Element) {
  const copy = portal.cloneNode(true) as HTMLElement;
  copy.inert = true;
  copy.ariaHidden = 'true';
  copy.toggleAttribute('data-leaving', true);
  for (const field of copy.querySelectorAll('[name]')) field.removeAttribute('name');
  const now = [...portal.querySelectorAll(MOVING)].map((part) => {
    const style = getComputedStyle(part);
    return MOVED_BY.map((property) => style[property]);
  });
  const tops = [...portal.querySelectorAll('*')].map(({scrollTop}) => scrollTop);
  return {copy, now, tops};
}

function leave({copy, now, tops}: ReturnType<typeof copyOf>, place: Element) {
  place.append(copy);
  copy.querySelectorAll('*').forEach((part, index) => {
    const top = tops[index];
    if (top) part.scrollTop = top;
  });
  const moving = [...copy.querySelectorAll<HTMLElement>(MOVING)];
  moving.forEach((part, index) => {
    for (const state of ['data-open', 'data-swiping', 'data-starting-style', 'data-ending-style'])
      part.removeAttribute(state);
    part.toggleAttribute('data-closed', true);
    part.style.removeProperty('transition');
    MOVED_BY.forEach((property, at) => (part.style[property] = now[index]?.[at] ?? ''));
  });
  copy.getBoundingClientRect();
  for (const part of moving) {
    part.toggleAttribute('data-ending-style', true);
    for (const property of MOVED_BY) part.style.removeProperty(property);
  }
  const ends = moving.flatMap((part) => part.getAnimations()).map(({finished}) => finished);
  void Promise.allSettled(ends).then(() => forget(copy));
}

function leavesAfterRemoval(popup: HTMLElement | null) {
  const portal = popup?.closest('[data-base-ui-portal]');
  if (!popup || !portal || isGone(popup) || isMotionReduced()) return;
  const place = portal.parentElement!;
  const last = copyOf(portal);
  leaving.add(last.copy);
  queueMicrotask(() => {
    const hasNextLayer = !leaving.has(last.copy);
    if (hasNextLayer || popup.isConnected || !place.isConnected) forget(last.copy);
    else leave(last, place);
  });
}

export function useLeavesWhenRemoved() {
  const popup = useRef<HTMLElement>(null);
  useLayoutEffect(() => () => leavesAfterRemoval(popup.current), []);
  return useCallback((opened: HTMLElement | null) => {
    popup.current = opened;
    if (opened) leaving.forEach(forget);
    const forgetsOpen = marksLayerOpen(opened);
    return () => {
      popup.current = null;
      forgetsOpen?.();
    };
  }, []);
}
