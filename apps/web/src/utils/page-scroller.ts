import type {AnyRouter, ParsedLocation, RouterHistory} from '@tanstack/react-router';

import {heightOf} from '@/components/core/use-measured';

import {forgetPlaces, lookAgain} from './hold-place';
import {isShown} from './is-shown';
import {onReaderInput} from './on-reader-input';

export const PAGE_SCROLLER = '[data-page-scroller]';

export function pageScroller(): HTMLElement | null {
  return document.querySelector<HTMLElement>(PAGE_SCROLLER);
}

export function roomToStay(area: HTMLElement | null, scroller = pageScroller()) {
  if (!area || !scroller) return 0;
  const {scrollTop, clientHeight, scrollHeight} = scroller;
  const around = scrollHeight - area.getBoundingClientRect().height;
  return Math.max(0, scrollTop + clientHeight - around);
}

const roomAbove = (part: HTMLElement) => parseFloat(getComputedStyle(part).scrollMarginTop) || 0;

export function isScrolledPast(part: HTMLElement) {
  const pageTop = pageScroller()?.getBoundingClientRect().top ?? 0;
  return part.getBoundingClientRect().top < Math.floor(pageTop + roomAbove(part));
}

export function goToPart(part: HTMLElement | null) {
  if (part) part.scrollIntoView({block: 'start', behavior: 'instant'});
  else scrollTo(pageScroller(), 0);
}

const sideScroller = () =>
  [
    ...document.querySelectorAll<HTMLElement>(
      '[data-side-scroller][role=group], [data-side-scroller] > [role=group]',
    ),
  ].find(isShown) ?? null;

let stopKeeping: (() => void) | null = null;

export function keepInPlace(row: HTMLElement) {
  stopKeeping?.();
  const top = row.getBoundingClientRect().top;
  const observer = new ResizeObserver(() => {
    const moved = row.getBoundingClientRect().top - top;
    if (row.isConnected && Math.abs(moved) > 1) pageScroller()?.scrollBy(0, moved);
  });
  const stop = () => {
    window.clearTimeout(timer);
    observer.disconnect();
    stopListening();
    stopKeeping = null;
  };
  const stopListening = onReaderInput(stop);
  const timer = window.setTimeout(stop, 1000);
  stopKeeping = stop;
  observer.observe(pageScroller()?.firstElementChild ?? document.body);
}

export function isPartlyInView(part: HTMLElement) {
  const {top, bottom} = part.getBoundingClientRect();
  return bottom > 0 && top < window.innerHeight;
}

export function keepRowInView(rows: string, opened?: HTMLElement | null) {
  if (opened?.isConnected && isPartlyInView(opened)) return keepInPlace(opened);
  const row = [...document.querySelectorAll<HTMLElement>(rows)].find(isPartlyInView);
  if (row) keepInPlace(row);
}

type Tops = {page: number | undefined; side?: number};
const scrollTops = new Map<string, Tops>();
let heldTops: Tops | undefined;
let stopFollowing: (() => void) | null = null;

export function holdPageScroll() {
  stopFollowing?.();
  const scroller = pageScroller();
  const held: Tops = {page: scroller?.scrollTop};
  heldTops = held;
  let isReaders = false;
  const follow = () => {
    if (isReaders) held.page = scroller?.scrollTop;
  };
  const stopListening = onReaderInput(() => (isReaders = true));
  scroller?.addEventListener('scroll', follow);
  stopFollowing = () => {
    stopListening();
    scroller?.removeEventListener('scroll', follow);
    stopFollowing = null;
  };
}

let broughtIntoView: HTMLElement | null = null;

export function bringIntoView(row: HTMLElement) {
  broughtIntoView = row;
  stopKeeping?.();
  row.scrollIntoView({block: 'nearest'});
  if (heldTops) heldTops.page = pageScroller()?.scrollTop;
}

function scrollTo(scroller: HTMLElement | null, top: number | undefined) {
  if (scroller && top !== undefined) scroller.scrollTop = top;
}

let releaseRoom: (() => void) | null = null;

function openAt(top: number) {
  const scroller = pageScroller();
  const content = scroller?.firstElementChild;
  if (!scroller || !(content instanceof HTMLElement)) return;
  const needed = top + scroller.clientHeight;
  const release = () => {
    sizes.disconnect();
    changes.disconnect();
    content.style.minHeight = '';
    releaseRoom = null;
  };
  // WebKit: lays out a new size container empty at first, so without this room the page loses its place.
  const keepRoomWhileFilled = () => {
    const filled = [...content.children].reduce((sum, part) => sum + heightOf(part), 0);
    if (releaseRoom && filled >= needed) return;
    content.style.minHeight = '';
    if (scroller.scrollHeight < needed - 1) release();
    else {
      content.style.minHeight = `${needed}px`;
      releaseRoom = release;
    }
  };
  const sizes = new ResizeObserver(keepRoomWhileFilled);
  // WebKit: reports a new size up to three frames late, so a change of content is measured at once.
  const changes = new MutationObserver(keepRoomWhileFilled);
  for (const part of content.children) sizes.observe(part);
  changes.observe(content, {childList: true, subtree: true});
  keepRoomWhileFilled();
  scroller.scrollTop = top;
}

export const entryKey = (location: ParsedLocation) => location.state.__TSR_key ?? location.href;

export const knowsScrollOf = (key: string | undefined) => key !== undefined && scrollTops.has(key);

export function holdScrollOf(location: ParsedLocation) {
  heldTops = scrollTops.get(entryKey(location));
}

// TanStack Router: its scroll restoration carries every scroller's position over to the next entry.
export function keepPageScrollForBack(router: {
  history: RouterHistory;
  subscribe: AnyRouter['subscribe'];
}) {
  let traversed = false;
  const savedWhileLeaving = new Set<string>();
  router.history.subscribe(({action}) => {
    traversed = action.type === 'BACK' || action.type === 'FORWARD' || action.type === 'GO';
  });
  router.subscribe('onBeforeLoad', ({fromLocation, hrefChanged}) => {
    if (hrefChanged) forgetPlaces();
    broughtIntoView = null;
    const scroller = pageScroller();
    if (!fromLocation || !scroller) return;
    const key = entryKey(fromLocation);
    if (savedWhileLeaving.has(key)) return;
    savedWhileLeaving.add(key);
    scrollTops.set(key, {page: scroller.scrollTop, side: sideScroller()?.scrollTop});
  });
  router.subscribe('onRendered', ({toLocation, pathChanged}) => {
    savedWhileLeaving.clear();
    const held = pathChanged ? undefined : heldTops;
    const tops = held ?? (traversed ? scrollTops.get(entryKey(toLocation)) : undefined);
    traversed = false;
    heldTops = undefined;
    stopFollowing?.();
    releaseRoom?.();
    if (pathChanged && tops?.page !== undefined) openAt(tops.page);
    else scrollTo(pageScroller(), tops?.page);
    if (tops?.page === undefined && broughtIntoView) {
      broughtIntoView.scrollIntoView({block: 'nearest'});
      keepInPlace(broughtIntoView);
    }
    scrollTo(sideScroller(), tops?.side);
    lookAgain();
  });
}
