import {type RowRoom, areClear} from './row-places';

export function barLabels({plot, line, labels}: RowRoom) {
  const slot = plot / labels.length;
  const last = labels.length - 1;
  const place = (index: number) => {
    const width = labels[index];
    const left = slot * (index + 0.5) - width / 2;
    return {index, width, left: Math.max(0, Math.min(left, plot - width))};
  };
  for (let every = 1; every <= last; every += 1) {
    const placed = labels.flatMap((_, index) =>
      (last - index) % every === 0 ? [place(index)] : [],
    );
    if (areClear(placed, line / 3)) return placed;
  }
  return labels.length === 0 ? [] : [place(last)];
}
