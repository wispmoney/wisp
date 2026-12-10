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
