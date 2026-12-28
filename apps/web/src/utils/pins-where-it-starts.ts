import {scrollerOf} from './scroller-of';

export function pinsWhereItStarts(column: HTMLElement | null) {
  if (!column) return;
  const start = column.parentElement!;
  const around = start.parentElement!;
  const pin = () => {
    const scroller = scrollerOf(column);
    const contentTop = scroller
      ? scroller.getBoundingClientRect().top - scroller.scrollTop
      : -window.scrollY;
    const startsAt = `${start.getBoundingClientRect().top - contentTop}px`;
    column.style.setProperty('--pinned-start', startsAt);
    return startsAt;
  };
  const fitsBelow = (startsAt: string) => column.style.setProperty('--pinned-above', startsAt);
  fitsBelow(pin());
  let nextFrame = 0;
  const sizes = new ResizeObserver(() => {
    const startsAt = pin();
    cancelAnimationFrame(nextFrame);
    nextFrame = requestAnimationFrame(() => fitsBelow(startsAt));
  });
  sizes.observe(around);
  sizes.observe(around.parentElement!);
  return () => {
    sizes.disconnect();
    cancelAnimationFrame(nextFrame);
  };
}
