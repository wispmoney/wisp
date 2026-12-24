import type {KeyboardEvent} from 'react';

export function keepFocusClearOfNav({key, target, currentTarget}: KeyboardEvent<HTMLElement>) {
  if (key !== 'Tab' || !(target instanceof Element) || !currentTarget.contains(target)) return;
  const roomForNav = parseFloat(getComputedStyle(currentTarget).scrollPaddingBottom);
  const clearBottom = currentTarget.getBoundingClientRect().bottom - roomForNav;
  // Firefox: leaves a control reached with Tab where it is once any part of it shows.
  if (target.getBoundingClientRect().bottom > clearBottom)
    target.scrollIntoView({block: 'nearest'});
}
