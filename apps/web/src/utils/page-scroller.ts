export const PAGE_SCROLLER = '[data-page-scroller]';

export function pageScroller(): HTMLElement | null {
  const viewport = document.querySelector<HTMLElement>(PAGE_SCROLLER);
  return viewport && getComputedStyle(viewport).overflowY !== 'visible' ? viewport : null;
}
