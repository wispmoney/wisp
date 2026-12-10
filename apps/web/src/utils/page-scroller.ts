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

const pageScrollTops = new Map<string, number>();
const entryKey = (location: ParsedLocation) => location.state.__TSR_key ?? location.href;

/**
 * Back and Forward return the content card to where it was left; every other move starts at the top
 * (`scrollToTopSelectors`), except one that passes `resetScroll: false`, such as opening details beside a list. The router's own scroll restoration would also carry every other scroller's position, such
 * as an open details body, over to the next entry.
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
  router.subscribe('onRendered', ({toLocation}) => {
    const top = traversed ? pageScrollTops.get(entryKey(toLocation)) : undefined;
    traversed = false;
    const scroller = pageScroller();
    if (scroller && top !== undefined) scroller.scrollTop = top;
  });
}
