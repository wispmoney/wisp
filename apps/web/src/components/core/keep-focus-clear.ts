import type {KeyboardEvent} from 'react';

import {isInPinnedFoot} from './page-marks';

export function keepFocusClear({key, target, currentTarget}: KeyboardEvent<HTMLElement>) {
  if (key !== 'Tab' || !(target instanceof Element) || !currentTarget.contains(target)) return;
  if (isInPinnedFoot(target)) return;
  const roomBelow = parseFloat(getComputedStyle(currentTarget).scrollPaddingBottom) || 0;
  const clearBottom = currentTarget.getBoundingClientRect().bottom - roomBelow;
  // Firefox: leaves a control reached with Tab where it is once any part of it shows.
  if (target.getBoundingClientRect().bottom > clearBottom)
    target.scrollIntoView({block: 'nearest'});
}
