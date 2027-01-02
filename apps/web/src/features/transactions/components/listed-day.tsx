import {type CSSProperties, type ReactNode, useLayoutEffect, useRef, useState} from 'react';

import {heightOf} from '@/components/core/use-measured';
import {useIsWide} from '@/hooks/use-is-wide';

const unusualHeights = new Map<string, number>();

const expectedHeightOf = (day: HTMLElement) =>
  parseFloat(getComputedStyle(day).containIntrinsicBlockSize.replace('auto', ''));

function rememberHeight(rows: string, day: HTMLElement) {
  const height = heightOf(day);
  if (height > 0 && Math.abs(height - expectedHeightOf(day)) > 0.5)
    unusualHeights.set(rows, height);
}

const drawOnce = (day: HTMLElement) => day.style.setProperty('content-visibility', 'visible');
const drawWhenNear = (day: HTMLElement) => day.style.removeProperty('content-visibility');

type ListedDayProps = {name: string; rowIds: string[]; children: ReactNode};

export function ListedDay({name, rowIds, children}: ListedDayProps) {
  const ref = useRef<HTMLElement>(null);
  const rows = rowIds.join();
  const layout = `${rows} ${useIsWide()}`;
  const laidOut = useRef(layout);
  const [height] = useState(() => unusualHeights.get(rows));
  useLayoutEffect(() => {
    const day = ref.current!;
    if (laidOut.current !== layout) drawOnce(day);
    laidOut.current = layout;
    const observer = new ResizeObserver(() => {
      rememberHeight(rows, day);
      drawWhenNear(day);
    });
    observer.observe(day);
    return () => observer.disconnect();
  }, [rows, layout]);
  return (
    <section
      ref={ref}
      aria-label={name}
      className='drawn-near'
      style={{'--rows': rowIds.length, '--day-height': height && `${height}px`} as CSSProperties}
    >
      {children}
    </section>
  );
}
