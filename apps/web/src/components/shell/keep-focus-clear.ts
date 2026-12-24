import {pageScroller} from '@/utils/page-scroller';

export function keepsFocusClear() {
  const follow = (event: KeyboardEvent) => {
    if (event.key !== 'Tab') return;
    // Firefox: leaves a control reached with Tab where it is once any part of it shows.
    requestAnimationFrame(() =>
      pageScroller()?.querySelector(':focus')?.scrollIntoView({block: 'nearest'}),
    );
  };
  document.addEventListener('keydown', follow);
  return () => document.removeEventListener('keydown', follow);
}
