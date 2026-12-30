import {useCallback, useLayoutEffect, useRef} from 'react';

import {isMotionReduced} from '@/utils/vibration';

import {marksLayerOpen} from './page-marks';

export const SHADE =
  'shade z-40 transition-opacity duration-enter ease-settle data-ending-style:opacity-0 motion-safe:data-starting-style:opacity-0';
export const SLIDES_UP =
  'transition-transform duration-enter ease-settle data-ending-style:translate-y-full motion-safe:data-starting-style:translate-y-full';
export const FADES =
  'transition-[opacity,translate] duration-enter ease-settle data-ending-style:opacity-0 motion-safe:data-starting-style:opacity-0';

const isGone = (popup: HTMLElement) =>
  popup.matches('[data-closed]') && popup.getAnimations().length === 0;

const MOVING = '.shade, [data-layer]';

function copyOf(portal: Element) {
  const copy = portal.cloneNode(true) as HTMLElement;
  copy.inert = true;
  copy.ariaHidden = 'true';
  copy.toggleAttribute('data-leaving', true);
  for (const field of copy.querySelectorAll('[name]')) field.removeAttribute('name');
  const now = [...portal.querySelectorAll(MOVING)].map((part) => {
    const {translate, scale, opacity} = getComputedStyle(part);
    return {translate, scale, opacity};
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
    for (const state of ['data-open', 'data-starting-style', 'data-ending-style'])
      part.removeAttribute(state);
    part.toggleAttribute('data-closed', true);
    Object.assign(part.style, now[index]);
  });
  copy.getBoundingClientRect();
  for (const part of moving) {
    part.toggleAttribute('data-ending-style', true);
    for (const property of ['translate', 'scale', 'opacity']) part.style.removeProperty(property);
  }
  const ends = moving.flatMap((part) => part.getAnimations()).map(({finished}) => finished);
  void Promise.allSettled(ends).then(() => copy.remove());
}

function leavesAfterRemoval(popup: HTMLElement | null) {
  const portal = popup?.closest('[data-base-ui-portal]');
  if (!popup || !portal || isGone(popup) || isMotionReduced()) return;
  const place = portal.parentElement!;
  const last = copyOf(portal);
  queueMicrotask(() => {
    if (!popup.isConnected && place.isConnected) leave(last, place);
  });
}

export function useLeavesWhenRemoved() {
  const popup = useRef<HTMLElement>(null);
  useLayoutEffect(() => () => leavesAfterRemoval(popup.current), []);
  return useCallback((opened: HTMLElement | null) => {
    popup.current = opened;
    const forgetsOpen = marksLayerOpen(opened);
    return () => {
      popup.current = null;
      forgetsOpen?.();
    };
  }, []);
}
