import {type RefObject, useLayoutEffect, useState} from 'react';

import {barLabels} from './bar-labels';

const EMPTY = {width: 0, height: 0, labels: [] as ReturnType<typeof barLabels>};

export function useBarLayout(
  plot: RefObject<HTMLElement | null>,
  row: RefObject<HTMLElement | null>,
  key: string,
) {
  const [layout, setLayout] = useState(EMPTY);
  useLayoutEffect(() => {
    const [area, ticks] = [plot.current!, row.current!];
    const labels = [...ticks.children] as HTMLElement[];
    const measure = () =>
      setLayout({
        width: area.clientWidth,
        height: area.clientHeight,
        labels: barLabels({
          plot: area.clientWidth,
          labels: labels.map((label) => label.offsetWidth),
          gap: ticks.offsetHeight / 3,
        }),
      });
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    observer.observe(ticks);
    measure();
    return () => observer.disconnect();
  }, [plot, row, key]);
  return layout;
}
