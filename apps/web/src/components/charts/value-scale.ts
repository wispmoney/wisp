import {formatWholeMoney, getFormatter} from '@/utils/money';

export const PLOT_WIDTH = 1000;
export const PLOT_HEIGHT = 178;
const PIN_ROOM = 41;
const PLOT_BOTTOM = 4;

const STEPS = [1, 2, 2.5, 5, 10];

export type ZeroLine = 'always' | 'when-near';

const NEAR_ZERO = 0.1;
const FITTED_ROOM = 0.05;

function rangeOf(values: readonly number[], zero: ZeroLine) {
  if (values.length === 0) return {low: 0, high: 0};
  const low = Math.min(...values);
  const high = Math.max(...values);
  const closest = low > 0 ? low : Math.max(0, -high);
  const furthest = Math.max(Math.abs(low), Math.abs(high));
  if (zero === 'always' || closest <= furthest * NEAR_ZERO)
    return {low: Math.min(0, low), high: Math.max(0, high)};
  const room = (high - low || furthest) * FITTED_ROOM;
  return {low: low - room, high: high + room};
}

export function valueScale(
  values: readonly number[],
  {zero = 'always', top = PIN_ROOM}: {zero?: ZeroLine; top?: number} = {},
) {
  const {low, high} = rangeOf(values, zero);
  const unit = Math.max(100, 10 ** Math.floor(Math.log10(Math.max(100, high - low) / 3)));
  const step = (STEPS.find((size) => size * unit * 3 >= high - low) ?? 10) * unit;
  const min = Math.floor(low / step) * step;
  const max = Math.max(Math.ceil(high / step) * step, min + step * 3);
  const ticks = Array.from({length: Math.round((max - min) / step) + 1}, (_, i) => min + i * step);
  const base = Math.min(max, Math.max(min, 0));
  const y = (cents: number) =>
    PLOT_HEIGHT - PLOT_BOTTOM - ((PLOT_HEIGHT - top - PLOT_BOTTOM) * (cents - min)) / (max - min);
  return {ticks, base, y};
}

export const indexScale = (count: number) => (index: number) =>
  count <= 1 ? PLOT_WIDTH : (PLOT_WIDTH * index) / (count - 1);

export const shareFromTop = (y: number) => `${(y / PLOT_HEIGHT) * 100}%`;

export const shareFromLeft = (x: number) => `${(x / PLOT_WIDTH) * 100}%`;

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

function axisMoney(cents: number, currency: string, wide: boolean) {
  return getFormatter(`axis:${currency}:${wide}`, {
    style: 'currency',
    currency,
    ...(wide ? {maximumFractionDigits: 0} : {notation: 'compact', maximumFractionDigits: 1}),
  })
    .format(cents / 100)
    .replace(/K$/, 'k');
}

export function axisLabels(ticks: readonly number[], currency: string, wide: boolean) {
  const labels = ticks.map((tick) => axisMoney(tick, currency, wide));
  const repeats = new Set(labels).size < labels.length;
  return repeats ? ticks.map((tick) => formatWholeMoney(tick / 100, currency)) : labels;
}
