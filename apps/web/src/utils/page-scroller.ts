import type {AnyRouter, ParsedLocation, RouterHistory} from '@tanstack/react-router';

export const PAGE_SCROLLER = '[data-page-scroller]';

export function pageScroller(): HTMLElement | null {
  return document.querySelector<HTMLElement>(PAGE_SCROLLER);
}

let stopKeeping: (() => void) | null = null;

export function keepInPlace(row: HTMLElement) {
  stopKeeping?.();
  const top = row.getBoundingClientRect().top;
  const observer = new ResizeObserver(() => {
    const moved = row.getBoundingClientRect().top - top;
    if (row.isConnected && Math.abs(moved) > 1) pageScroller()?.scrollBy(0, moved);
  });
  const events = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;
  const startedAt = performance.now();
  const onInput = (event: Event) => {
    if (event.timeStamp > startedAt) stop();
  };
  const stop = () => {
    window.clearTimeout(timer);
    observer.disconnect();
    for (const event of events) window.removeEventListener(event, onInput);
    stopKeeping = null;
  };
  const timer = window.setTimeout(stop, 1000);
  stopKeeping = stop;
  observer.observe(pageScroller()?.firstElementChild ?? document.body);
  for (const event of events) window.addEventListener(event, onInput, {passive: true});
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

const pageScrollTops = new Map<string, number>();
let heldScrollTop: number | undefined;

export function holdPageScroll() {
  heldScrollTop = pageScroller()?.scrollTop;
}

export const entryKey = (location: ParsedLocation) => location.state.__TSR_key ?? location.href;

export function holdScrollOf(location: ParsedLocation) {
  heldScrollTop = pageScrollTops.get(entryKey(location));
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
    pageScrollTops.set(key, scroller.scrollTop);
  });
  router.subscribe('onRendered', ({toLocation, pathChanged}) => {
    savedWhileLeaving.clear();
    const held = pathChanged ? undefined : heldScrollTop;
    const top = held ?? (traversed ? pageScrollTops.get(entryKey(toLocation)) : undefined);
    traversed = false;
    heldScrollTop = undefined;
    const scroller = pageScroller();
    if (scroller && top !== undefined) scroller.scrollTop = top;
  });
}
