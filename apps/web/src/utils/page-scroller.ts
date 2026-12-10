/** The content card (`SidebarInset`), which scrolls the page from `md` up. On phones the window scrolls instead. */
export const PAGE_SCROLLER = "[data-sidebar='inset']";

/** The content card while it is the page's scroller, otherwise null for the window. */
export function pageScroller(): HTMLElement | null {
  const card = document.querySelector<HTMLElement>(PAGE_SCROLLER);
  return card && getComputedStyle(card).overflowY !== 'visible' ? card : null;
}
