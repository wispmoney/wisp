import {pageScroller} from '@/utils/page-scroller';

export function keepsFocusClear() {
  const follow = (event: KeyboardEvent) => {
    if (event.key !== 'Tab') return;
    requestAnimationFrame(() => {
      const focused = document.activeElement;
      // Firefox: leaves a control reached with Tab where it is once any part of it shows.
      if (pageScroller()?.contains(focused)) focused?.scrollIntoView({block: 'nearest'});
    });
  };
  document.addEventListener('keydown', follow);
  return () => document.removeEventListener('keydown', follow);
}
