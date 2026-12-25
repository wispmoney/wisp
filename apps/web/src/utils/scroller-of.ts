export function scrollerOf(element: HTMLElement) {
  let parent = element.parentElement;
  while (parent && !['auto', 'scroll'].includes(getComputedStyle(parent).overflowY))
    parent = parent.parentElement;
  return parent;
}
