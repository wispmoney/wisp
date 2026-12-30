import {useLayoutEffect, useRef} from 'react';

const sum = (widths: number[]) => widths.reduce((total, width) => total + width, 0);

function keepBehindTab(highlight: HTMLElement, tab: number) {
  const nav = highlight.closest('nav')!;
  const fill = highlight.querySelector('span')!;
  const tabColumns = () => getComputedStyle(nav).gridTemplateColumns;
  let placedColumns = '';
  const place = () => {
    placedColumns = tabColumns();
    const widths = placedColumns.split(' ').map(parseFloat);
    const width = widths[tab] ?? 0;
    const isOnTab = width > 0;
    highlight.hidden = !isOnTab;
    if (!isOnTab) return;
    highlight.style.translate = `${sum(widths.slice(0, tab))}px`;
    fill.style.translate = `${width - sum(widths)}px`;
  };
  const tabsResize = new ResizeObserver(() => {
    if (tabColumns() === placedColumns) return;
    place();
    for (const slide of highlight.getAnimations({subtree: true})) slide.finish();
  });
  place();
  for (const link of nav.querySelectorAll('a')) tabsResize.observe(link);
  return () => tabsResize.disconnect();
}

export function NavSurface({current}: {current: number}) {
  const highlight = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => keepBehindTab(highlight.current!, current), [current]);
  return (
    <span aria-hidden data-dock-surface='' className='dock-surface'>
      <span
        ref={highlight}
        hidden
        data-tab-highlight=''
        className='absolute inset-dock-inset overflow-hidden rounded-tab transition-[translate] duration-enter ease-settle forced-colors:invisible'
      >
        <span className='block h-full rounded-tab bg-tab-current transition-[translate] duration-enter ease-settle' />
      </span>
    </span>
  );
}
