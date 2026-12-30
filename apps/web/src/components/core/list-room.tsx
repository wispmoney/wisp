import {type ReactNode, type RefObject, useLayoutEffect, useRef} from 'react';

import {ScrollArea} from './scroll-area';

const LEAST_ROWS = 5;
const CUT_ROW = 0.55;
const LINE = 16;
const WIDE = '(width >= 1000px)';

const listScrollerIn = (element: Element) =>
  element.querySelector<HTMLElement>('[data-fills-page] [role="group"]');

const rowHeightIn = (room: HTMLElement) =>
  room.querySelector<HTMLElement>('[role="option"], li')?.offsetHeight ??
  parseFloat(getComputedStyle(room).getPropertyValue('--spacing-choice'));

function endInsideRow(room: HTMLElement, row: number) {
  const wholeRows = Math.floor(room.clientHeight / row - CUT_ROW);
  room.style.setProperty('--list-room', `${(wholeRows + CUT_ROW) * row}px`);
}

function fillOrLeave(room: HTMLElement, page: HTMLElement) {
  const top = page.scrollTop;
  const listTop = listScrollerIn(room.parentElement!)?.scrollTop ?? 0;
  room.toggleAttribute('data-fills-page', window.matchMedia(WIDE).matches);
  const row = rowHeightIn(room);
  if (room.hasAttribute('data-fills-page') && room.clientHeight >= LEAST_ROWS * row) {
    endInsideRow(room, row);
    listScrollerIn(room.parentElement!)!.scrollTop = listTop;
    return;
  }
  room.removeAttribute('data-fills-page');
  page.scrollTop = top;
}

function elementsAbove(room: HTMLElement, column: HTMLElement) {
  const above: Element[] = [];
  for (let part: Element = room; part !== column; part = part.parentElement!)
    for (let one = part.previousElementSibling; one; one = one.previousElementSibling)
      above.push(one);
  return above;
}

export function ListRoom({
  label,
  startsOverWith,
  placeRef,
  children,
}: {
  label: string;
  startsOverWith?: string;
  placeRef?: RefObject<number>;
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
    const list = listScrollerIn(column);
    if (list) list.scrollTop = placeRef?.current ?? 0;
    const observer = new ResizeObserver(fit);
    observer.observe(page);
    for (const above of elementsAbove(room, column)) observer.observe(above);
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
  }, [placeRef]);
  const shown = useRef(startsOverWith);
  useLayoutEffect(() => {
    if (shown.current === startsOverWith) return;
    shown.current = startsOverWith;
    const list = listScrollerIn(box.current!.parentElement!);
    if (list) list.scrollTop = 0;
  }, [startsOverWith]);
  return (
    <div
      ref={box}
      className='list-room'
      onScrollCapture={({currentTarget}) => {
        const list = listScrollerIn(currentTarget.parentElement!);
        if (list && placeRef) placeRef.current = list.scrollTop;
      }}
    >
      <ScrollArea label={label} className='list-room-area' viewportClassName='list-room-view'>
        {children}
      </ScrollArea>
    </div>
  );
}
