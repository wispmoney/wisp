import {type ReactNode, useLayoutEffect, useRef} from 'react';

import {listScrollerIn} from '@/utils/scroller-of';

import {ScrollArea} from './scroll-area';

const LEAST_ROWS = 5;
const LINE = 16;
const WIDE = '(width >= 1000px)';

const rowHeightIn = (room: HTMLElement) =>
  room.querySelector<HTMLElement>('[role="option"]')?.offsetHeight ??
  parseFloat(getComputedStyle(room).getPropertyValue('--spacing-choice'));

function fillOrLeave(room: HTMLElement, page: HTMLElement) {
  const top = page.scrollTop;
  const listTop = listScrollerIn(room.parentElement!)?.scrollTop ?? 0;
  room.toggleAttribute('data-fills-page', window.matchMedia(WIDE).matches);
  if (room.hasAttribute('data-fills-page') && room.clientHeight >= LEAST_ROWS * rowHeightIn(room)) {
    listScrollerIn(room.parentElement!)!.scrollTop = listTop;
    return;
  }
  room.removeAttribute('data-fills-page');
  page.scrollTop = top;
}

export function ListRoom({
  label,
  startsOverWith,
  children,
}: {
  label: string;
  startsOverWith?: string;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const room = box.current!;
    const page = room.closest<HTMLElement>('[data-page-scroller]');
    if (!page) return;
    const column = room.closest<HTMLElement>('.step-body')!;
    const fit = () => fillOrLeave(room, page);
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(page);
    const above = room.previousElementSibling;
    if (above) observer.observe(above);
    const wheel = (event: WheelEvent) => {
      const list = listScrollerIn(column);
      if (!list || event.ctrlKey || list.contains(event.target as Node)) return;
      event.preventDefault();
      list.scrollTop += event.deltaY * (event.deltaMode === WheelEvent.DOM_DELTA_LINE ? LINE : 1);
    };
    column.addEventListener('wheel', wheel, {passive: false});
    return () => {
      observer.disconnect();
      column.removeEventListener('wheel', wheel);
    };
  }, []);
  const shown = useRef(startsOverWith);
  useLayoutEffect(() => {
    if (shown.current === startsOverWith) return;
    shown.current = startsOverWith;
    const list = listScrollerIn(box.current!.parentElement!);
    if (list) list.scrollTop = 0;
  }, [startsOverWith]);
  return (
    <div ref={box} className='list-room'>
      <ScrollArea label={label} className='list-room-area' viewportClassName='list-room-view'>
        {children}
      </ScrollArea>
    </div>
  );
}
