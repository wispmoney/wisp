import {type RefObject, useLayoutEffect, useState} from 'react';

import {chartDates, datesToTry} from './chart-dates';

export function useChartDates(
  row: RefObject<HTMLElement | null>,
  key: string,
  count: number,
  most: number,
) {
  const [shown, setShown] = useState<number[]>([]);
  useLayoutEffect(() => {
    const dates = row.current!;
    const labels = [...dates.children] as HTMLElement[];
    const tried = datesToTry(count, most);
    const choose = () => {
      const widths = new Array<number>(count).fill(0);
      tried.forEach((index, i) => (widths[index] = labels[i].offsetWidth));
      const gap = labels[0].offsetHeight / 2;
      setShown(chartDates({plot: dates.clientWidth, labels: widths, gap}, most));
    };
    const observer = new ResizeObserver(choose);
    observer.observe(dates);
    observer.observe(labels[0]);
    choose();
    return () => observer.disconnect();
  }, [row, key, count, most]);
  return shown;
}
