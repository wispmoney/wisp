import type {AnyRouter, ParsedLocation, RouterHistory} from '@tanstack/react-router';

export const PAGE_SCROLLER = '[data-page-scroller]';

export function pageScroller(): HTMLElement | null {
  const viewport = document.querySelector<HTMLElement>(PAGE_SCROLLER);
  return viewport && getComputedStyle(viewport).overflowY !== 'visible' ? viewport : null;
}

/**
 * How much of the page scroller's end a bar pinned over it covers, set on the scroller's root, so the content card's
 * scrollbar track stops where the bar starts. Only that scrollbar reads it. Radix measures the track from the
 * scrollbar's own box, so the thumb still maps the whole scroll range.
 */
export const PAGE_END_INSET = '--page-end-inset';

let stopKeeping: (() => void) | null = null;

/**
 * Opening or closing details beside a list changes its width, and its rows can change between one line and two a frame
 * or more later: the opened row stays where it was through that reflow, for a second or until the owner scrolls or
 * clicks.
 */
export function keepInPlace(row: HTMLElement) {
  stopKeeping?.();
  const top = row.getBoundingClientRect().top;
  const observer = new ResizeObserver(() => {
    const moved = row.getBoundingClientRect().top - top;
    if (row.isConnected && Math.abs(moved) > 1) (pageScroller() ?? window).scrollBy(0, moved);
  });
  const events = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;
  const startedAt = performance.now();
  // The key or click that closed the details may still be on its way to the window.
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
  observer.observe(row.closest('main') ?? document.body);
  for (const event of events) window.addEventListener(event, onInput, {passive: true});
}

/** On close, the opened row stays put while it is on screen; once the owner has scrolled it away, the first row in view. */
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

/** The next move within this page, a return through history included, leaves the content card where it is now. */
export function holdPageScroll() {
  heldScrollTop = pageScroller()?.scrollTop;
}

const entryKey = (location: ParsedLocation) => location.state.__TSR_key ?? location.href;

/**
 * Back and Forward return the content card to where it was left; every other move starts at the top
 * (`scrollToTopSelectors`), except one that passes `resetScroll: false` or follows `holdPageScroll`, such as opening
 * or closing details beside a list. The router's own scroll restoration would also carry every other scroller's
 * position, such as an open details body, over to the next entry.
 */
export function keepPageScrollForBack(router: {
  history: RouterHistory;
  subscribe: AnyRouter['subscribe'];
}) {
  let traversed = false;
  router.history.subscribe(({action}) => {
    traversed = action.type === 'BACK' || action.type === 'FORWARD' || action.type === 'GO';
  });
  router.subscribe('onBeforeLoad', ({fromLocation}) => {
    const scroller = pageScroller();
    if (fromLocation && scroller) pageScrollTops.set(entryKey(fromLocation), scroller.scrollTop);
  });
  router.subscribe('onRendered', ({toLocation, pathChanged}) => {
    const held = pathChanged ? undefined : heldScrollTop;
    const top = held ?? (traversed ? pageScrollTops.get(entryKey(toLocation)) : undefined);
    traversed = false;
    heldScrollTop = undefined;
    const scroller = pageScroller();
    if (scroller && top !== undefined) scroller.scrollTop = top;
  });
}
