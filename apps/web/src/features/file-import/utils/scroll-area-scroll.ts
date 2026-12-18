const scrollAreaViewport = (element: Element) =>
  element.closest<HTMLElement>('[data-radix-scroll-area-viewport]');

export function scrollEndIntoScrollArea(element: HTMLElement) {
  const viewport = scrollAreaViewport(element);
  if (!viewport) return;
  const [box, view] = [element.getBoundingClientRect(), viewport.getBoundingClientRect()];
  const endOutOfViewBy = Math.min(box.bottom - view.bottom, box.top - view.top);
  if (endOutOfViewBy > 0) viewport.scrollTop += endOutOfViewBy;
}

export function scrollToTopOfScrollArea(element: Element) {
  const viewport = scrollAreaViewport(element);
  if (viewport)
    viewport.scrollTop +=
      element.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
}
