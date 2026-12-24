import {type RefObject, useEffectEvent, useLayoutEffect, useState} from 'react';

import type {RowRoom} from './row-places';

export function useRowPlaces<T>(
  row: RefObject<HTMLElement | null>,
  key: string,
  place: (room: RowRoom) => T[],
) {
  const [layout, setLayout] = useState({width: 0, height: 0, places: [] as T[]});
  const measure = useEffectEvent(() => {
    const labels = row.current!;
    const plot = labels.parentElement!;
    setLayout({
      width: plot.clientWidth,
      height: plot.clientHeight,
      places: place({
        plot: plot.clientWidth,
        line: labels.offsetHeight,
        labels: Array.from(labels.children, (label) => (label as HTMLElement).offsetWidth),
      }),
    });
  });
  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => measure());
    observer.observe(row.current!);
    observer.observe(row.current!.parentElement!);
    return () => observer.disconnect();
  }, [row, key]);
  return layout;
}
