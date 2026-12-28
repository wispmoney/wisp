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
    const fromTop = start.getBoundingClientRect().top - contentTop;
    column.style.setProperty('--pinned-start', `${fromTop}px`);
  };
  pin();
  let nextFrame = 0;
  const sizes = new ResizeObserver(() => {
    cancelAnimationFrame(nextFrame);
    nextFrame = requestAnimationFrame(pin);
  });
  sizes.observe(around);
  sizes.observe(around.parentElement!);
  return () => {
    sizes.disconnect();
    cancelAnimationFrame(nextFrame);
  };
}
