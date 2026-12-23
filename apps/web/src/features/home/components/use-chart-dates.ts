import {type RefObject, useLayoutEffect, useState} from 'react';

import {chartDates} from '../utils/chart-dates';

export function useChartDates(row: RefObject<HTMLElement | null>, key: string, most: number) {
  const [shown, setShown] = useState<number[]>([]);
  useLayoutEffect(() => {
    const dates = row.current!;
    const labels = [...dates.children] as HTMLElement[];
    const choose = () =>
      setShown(
        chartDates(
          {
            plot: dates.clientWidth,
            labels: labels.map((label) => label.offsetWidth),
            gap: labels[0].offsetHeight / 2,
          },
          most,
        ),
      );
    const observer = new ResizeObserver(choose);
    observer.observe(dates);
    observer.observe(labels[0]);
    choose();
    return () => observer.disconnect();
  }, [row, key, most]);
  return shown;
}
