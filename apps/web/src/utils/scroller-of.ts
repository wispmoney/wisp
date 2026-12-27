const scrolls = (element: HTMLElement) =>
  ['auto', 'scroll'].includes(getComputedStyle(element).overflowY);

export function scrollerOf(element: HTMLElement) {
  let nearest = element.parentElement;
  while (nearest && !scrolls(nearest)) nearest = nearest.parentElement;
  const popup = nearest?.closest<HTMLElement>('[data-popup-content]');
  return popup && scrolls(popup) ? popup : nearest;
}

export function overflowingScrollerOf(element: HTMLElement) {
  let scroller = scrollerOf(element);
  while (scroller && scroller.scrollHeight <= scroller.clientHeight + 1) {
    const outer = scrollerOf(scroller);
    if (!outer) break;
    scroller = outer;
  }
  return scroller;
}
