import {type RowRoom, areClear} from './row-places';

export function dateShift(index: number, count: number) {
  if (index === count - 1) return 1;
  return index === 0 ? 0 : 0.5;
}

const spread = (last: number, gaps: number) =>
  Array.from({length: gaps + 1}, (_, i) => Math.round((i * last) / gaps));

export function datesToTry(count: number, most: number) {
  const last = count - 1;
  const tries = Array.from({length: Math.min(most, last)}, (_, i) => spread(last, i + 1));
  return [...new Set([last, ...tries.flat()])].sort((a, b) => a - b);
}

export function chartDates({plot, line, labels}: RowRoom, count: number, most: number) {
  const last = count - 1;
  const widths = new Map(datesToTry(count, most).map((index, i) => [index, labels[i]]));
  const place = (index: number) => {
    const width = widths.get(index)!;
    const day = last === 0 ? plot : (plot * index) / last;
    return {width, left: day - dateShift(index, count) * width};
  };
  for (let gaps = Math.min(most, last); gaps > 0; gaps -= 1) {
    const shown = spread(last, gaps);
    if (areClear(shown.map(place), line / 2)) return shown;
  }
  return [last];
}
