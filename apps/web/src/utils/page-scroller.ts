export const PAGE_SCROLLER = "[data-sidebar='inset']";

export function pageScroller(): HTMLElement | null {
  const card = document.querySelector<HTMLElement>(PAGE_SCROLLER);
  return card && getComputedStyle(card).overflowY !== 'visible' ? card : null;
}
