import type {AnyRouter, ParsedLocation, RouterHistory} from '@tanstack/react-router';

export const PAGE_SCROLLER = '[data-page-scroller]';

export function pageScroller(): HTMLElement | null {
  return document.querySelector<HTMLElement>(PAGE_SCROLLER);
}

export function roomToStay(area: HTMLElement | null) {
  const scroller = pageScroller();
  if (!area || !scroller) return 0;
  const {scrollTop, clientHeight, scrollHeight} = scroller;
  const around = scrollHeight - area.offsetHeight;
  return Math.max(0, Math.ceil(scrollTop + clientHeight - around));
}

const sideScroller = () =>
  document.querySelector<HTMLElement>(
    '[data-side-scroller][role=group], [data-side-scroller] > [role=group]',
  );

let stopKeeping: (() => void) | null = null;

function keepWhileSettling(correct: () => void, {whileLoading = false} = {}) {
  stopKeeping?.();
  const scroller = pageScroller();
  const observer = new ResizeObserver(correct);
  const events = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;
  const startedAt = performance.now();
  const onInput = (event: Event) => {
    if (event.timeStamp > startedAt) stop();
  };
  const stop = () => {
    window.clearInterval(timer);
    observer.disconnect();
    scroller?.removeEventListener('scroll', correct);
    for (const event of events) window.removeEventListener(event, onInput);
    stopKeeping = null;
  };
  const timer = window.setInterval(() => {
    if (!whileLoading || !scroller?.querySelector('[aria-busy=true]')) stop();
  }, 1000);
  stopKeeping = stop;
  observer.observe(scroller?.firstElementChild ?? document.body);
  if (whileLoading) scroller?.addEventListener('scroll', correct, {passive: true});
  for (const event of events) window.addEventListener(event, onInput, {passive: true});
}

export function keepInPlace(row: HTMLElement) {
  const top = row.getBoundingClientRect().top;
  keepWhileSettling(() => {
    const moved = row.getBoundingClientRect().top - top;
    if (row.isConnected && Math.abs(moved) > 1) pageScroller()?.scrollBy(0, moved);
  });
}

export function keepRowInView(rows: string, opened?: HTMLElement | null) {
  const inView = (row: HTMLElement) => {
    const {top, bottom} = row.getBoundingClientRect();
    return bottom > 0 && top < window.innerHeight;
  };
  const row =
    opened?.isConnected && inView(opened)
      ? opened
      : [...document.querySelectorAll<HTMLElement>(rows)].find(inView);
  if (row) keepInPlace(row);
}

type Tops = {page: number | undefined; side?: number};
const scrollTops = new Map<string, Tops>();
let heldTops: Tops | undefined;

export function holdPageScroll() {
  heldTops = {page: pageScroller()?.scrollTop};
}

function scrollTo(scroller: HTMLElement | null, top: number | undefined) {
  if (scroller && top !== undefined) scroller.scrollTop = top;
}

function returnTo(top: number) {
  const scroller = pageScroller();
  if (!scroller) return;
  scroller.scrollTop = top;
  // WebKit: lays out a new size container empty at first, so the page is short for a moment and loses its place.
  keepWhileSettling(
    () => {
      if (scroller.scrollTop < top) scroller.scrollTop = top;
    },
    {whileLoading: true},
  );
}

export const entryKey = (location: ParsedLocation) => location.state.__TSR_key ?? location.href;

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
  router.subscribe('onBeforeLoad', ({fromLocation}) => {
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
    if (pathChanged) stopKeeping?.();
    if (tops?.page !== undefined) returnTo(tops.page);
    scrollTo(sideScroller(), tops?.side);
  });
}
