import {formatCompactCount, formatCount} from '@/utils/count';
import {formatCompactMoney, formatWholeMoney} from '@/utils/money';
import {pairsOf} from '@/utils/pairs-of';

import {axisTicks} from './chart-axis';

export const PLOT_WIDTH = 1000;
export const PLOT_HEIGHT = 178;
const PIN_ROOM = 41;
const PLOT_BOTTOM = 4;

const STEPS = [1, 2, 2.5, 5, 10];

export type ZeroLine = 'always' | 'when-near';

const FITTED_ROOM = 0.05;

function rangeOf(values: readonly number[], zero: ZeroLine) {
  if (values.length === 0) return {low: 0, high: 0};
  const low = Math.min(...values);
  const high = Math.max(...values);
  if (zero === 'always' || low * high <= 0) return {low: Math.min(0, low), high: Math.max(0, high)};
  const room = (high - low || Math.abs(high)) * FITTED_ROOM;
  return low > 0
    ? {low: Math.max(0, low - room), high: high + room}
    : {low: low - room, high: Math.min(0, high + room)};
}

export function valueScale(
  values: readonly number[],
  {
    zero = 'always',
    top = PIN_ROOM,
    smallest = 100,
  }: {zero?: ZeroLine; top?: number; smallest?: number} = {},
) {
  const {low, high} = rangeOf(values, zero);
  const unit = Math.max(smallest, 10 ** Math.floor(Math.log10(Math.max(smallest, high - low) / 3)));
  const step =
    (STEPS.find((size) => (size * unit) % smallest === 0 && size * unit * 3 >= high - low) ?? 10) *
    unit;
  const min = Math.floor(low / step) * step;
  const max = Math.max(Math.ceil(high / step) * step, min + step * 3);
  const ticks = Array.from({length: Math.round((max - min) / step) + 1}, (_, i) => min + i * step);
  const base = Math.min(max, Math.max(min, 0));
  return {ticks, base, y: placeBetween(min, max, top)};
}

const placeBetween = (min: number, max: number, top: number) => (cents: number) =>
  PLOT_HEIGHT - PLOT_BOTTOM - ((PLOT_HEIGHT - top - PLOT_BOTTOM) * (cents - min)) / (max - min);

export function paymentScale(values: readonly number[], top: number) {
  const ticks = axisTicks(0, Math.max(0, ...values)).map((amount) => Math.round(amount * 100));
  return {ticks, y: placeBetween(Math.min(...ticks), Math.max(...ticks), top)};
}

export const indexScale = (count: number) => (index: number) =>
  count <= 1 ? PLOT_WIDTH : (PLOT_WIDTH * index) / (count - 1);

export function placeScale(places: readonly number[], readable = places.length) {
  const last = places[places.length - 1] ?? 0;
  return {
    x: (index: number) => indexScale(last + 1)(places[index] ?? index),
    indexAt: (share: number) =>
      places.slice(0, readable).reduce((nearest, place, index) => {
        const away = (one: number) => Math.abs(one - share * last);
        return away(place) < away(places[nearest]!) ? index : nearest;
      }, 0),
  };
}

export const shareFromTop = (y: number) => `${(y / PLOT_HEIGHT) * 100}%`;

export const shareFromLeft = (x: number) => `${(x / PLOT_WIDTH) * 100}%`;

export type Point = {index: number; cents: number};

export function heightsBetween(
  points: readonly Point[],
  [from, to]: readonly [number, number],
  x: (index: number) => number,
  y: (cents: number) => number,
) {
  return pairsOf(points).flatMap(({before, item}) => {
    const [start, end] = [x(before.index), x(item.index)];
    if (end < from || start > to) return [];
    const top = y(before.cents);
    return [from, to].map((place) => {
      const along = Math.min(1, Math.max(0, (place - start) / (end - start)));
      const at = alongCurve(along);
      return top + (y(item.cents) - top) * at * at * (3 - 2 * at);
    });
  });
}

export const highestBetween = (...drawn: Parameters<typeof heightsBetween>) =>
  Math.min(...heightsBetween(...drawn));

function alongCurve(share: number) {
  let [low, high] = [0, 1];
  for (let step = 0; step < 20; step++) {
    const at = (low + high) / 2;
    if (1.5 * at * (1 - at) + at ** 3 < share) low = at;
    else high = at;
  }
  return high;
}

export function smoothPath(
  points: readonly Point[],
  x: (index: number) => number,
  y: (cents: number) => number,
) {
  const [first] = points;
  if (!first) return '';
  const curves = pairsOf(points).map(({before, item: {index, cents}}) => {
    const middle = (x(before.index) + x(index)) / 2;
    return `C${middle} ${y(before.cents)} ${middle} ${y(cents)} ${x(index)} ${y(cents)}`;
  });
  return [`M${x(first.index)} ${y(first.cents)}`, ...curves].join(' ');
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

export function axisLabels(ticks: readonly number[], currency: string | null, wide: boolean) {
  const compact = (tick: number, digits?: number) =>
    currency === null
      ? formatCompactCount(tick, digits)
      : formatCompactMoney(tick / 100, currency, digits);
  const whole = (tick: number) =>
    currency === null ? formatCount(tick) : formatWholeMoney(tick / 100, currency);
  const short = ticks.map((tick) => compact(tick));
  const isExact = ticks.every((tick, i) => compact(tick, 9) === short[i]);
  return isExact && !wide ? short : ticks.map(whole);
}
