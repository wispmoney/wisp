import {type RowRoom, areClear} from './row-places';

export function barLabels({plot, line, labels}: RowRoom) {
  const slot = plot / labels.length;
  const last = labels.length - 1;
  const places = labels.map((width, index) => {
    const left = slot * (index + 0.5) - width / 2;
    return {index, width, left: Math.max(0, Math.min(left, plot - width))};
  });
  for (let every = 1; every <= last; every += 1) {
    const placed = places.filter(({index}) => (last - index) % every === 0);
    if (areClear(placed, line / 3)) return placed;
  }
  return places.slice(-1);
}
