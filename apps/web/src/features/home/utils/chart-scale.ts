import type {SpendingDay} from './spending-days';

export const PLOT_WIDTH = 1000;
export const PLOT_HEIGHT = 178;
const PLOT_TOP = 41;
const PLOT_BOTTOM = 4;

const STEPS = [1, 2, 2.5, 5, 10];

export function chartScale(days: readonly SpendingDay[]) {
  const values = days.flatMap(({through, usual}) => [through ?? 0, usual ?? 0]);
  const high = Math.max(0, ...values);
  const low = Math.min(0, ...values);
  const unit = Math.max(100, 10 ** Math.floor(Math.log10(Math.max(100, high - low) / 3)));
  const step = (STEPS.find((size) => size * unit * 3 >= high - low) ?? 10) * unit;
  const min = Math.floor(low / step) * step;
  const max = Math.max(Math.ceil(high / step) * step, min + step * 3);
  const ticks = Array.from({length: Math.round((max - min) / step) + 1}, (_, i) => min + i * step);
  const count = days.length;
  const x = (index: number) => (count <= 1 ? PLOT_WIDTH : (PLOT_WIDTH * index) / (count - 1));
  const y = (cents: number) =>
    PLOT_HEIGHT -
    PLOT_BOTTOM -
    ((PLOT_HEIGHT - PLOT_TOP - PLOT_BOTTOM) * (cents - min)) / (max - min);
  return {ticks, x, y};
}

export type Point = {index: number; cents: number};

export function smoothPath(
  points: readonly Point[],
  x: (index: number) => number,
  y: (cents: number) => number,
) {
  return points
    .map(({index, cents}, at) => {
      if (at === 0) return `M${x(index)} ${y(cents)}`;
      const previous = points[at - 1];
      const middle = (x(previous.index) + x(index)) / 2;
      return `C${middle} ${y(previous.cents)} ${middle} ${y(cents)} ${x(index)} ${y(cents)}`;
    })
    .join(' ');
}

export function runsOf<T>(items: readonly T[], keep: (item: T) => boolean) {
  const runs: {from: number; to: number}[] = [];
  items.forEach((item, index) => {
    if (!keep(item)) return;
    const run = runs[runs.length - 1];
    if (run && run.to === index - 1) run.to = index;
    else runs.push({from: index, to: index});
  });
  return runs;
}
