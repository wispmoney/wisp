import {expect, test} from 'vitest';

import {axisTicks} from '../../src/components/charts/chart-axis';
import {
  PLOT_HEIGHT,
  axisLabels,
  heightsBetween,
  paymentScale,
  valueScale,
} from '../../src/components/charts/value-scale';

const labelled = (values: number[], zero: 'always' | 'when-near' = 'always') =>
  valueScale(values, {zero}).ticks.map((cents) => cents / 100);

test('an axis for amounts always holds zero', () => {
  expect(labelled([110_909])).toEqual([0, 500, 1000, 1500]);
  expect(labelled([-18_000, 51_000])).toEqual([-250, 0, 250, 500, 750]);
  expect(labelled([-300_000])).toEqual([-3000, -2000, -1000, 0]);
  expect(labelled([0, 0])).toEqual([0, 1, 2, 3]);
  expect(labelled([])).toEqual([0, 1, 2, 3]);
});

test('an axis for counts goes up in whole numbers', () => {
  const ticks = (values: number[]) => valueScale(values, {smallest: 1}).ticks;
  expect(ticks([0, 0])).toEqual([0, 1, 2, 3]);
  expect(ticks([5])).toEqual([0, 2, 4, 6]);
  expect(ticks([54])).toEqual([0, 20, 40, 60]);
  expect(axisLabels([0, 500, 1000, 1500], null, false)).toEqual(['0', '500', '1k', '1.5k']);
  expect(axisLabels([0, 500, 1000, 1500], null, true)).toEqual(['0', '500', '1,000', '1,500']);
});

test('an axis for balances holds zero only when a balance comes near it', () => {
  expect(labelled([9_400_000, 9_450_000], 'when-near')).toEqual([
    93_800, 94_000, 94_200, 94_400, 94_600,
  ]);
  expect(labelled([-250_000, -210_000], 'when-near')).toEqual([-2600, -2400, -2200, -2000]);
  expect(labelled([1_000, 100_000], 'when-near')).toEqual([0, 500, 1000, 1500]);
  expect(labelled([5_000, 100_000], 'when-near')).toEqual([0, 500, 1000, 1500]);
  expect(labelled([-90_000, 120_000], 'when-near')).toEqual([-1000, 0, 1000, 2000]);
  expect(labelled([0, 100_000], 'when-near')).toEqual([0, 500, 1000, 1500]);
  expect(labelled([-100_000, 0], 'when-near')).toEqual([-1000, -500, 0, 500]);
  expect(labelled([], 'when-near')).toEqual([0, 1, 2, 3]);
});

test('every value lies inside the plot, and the base is zero or the end of the axis nearest to it', () => {
  for (const zero of ['always', 'when-near'] as const)
    for (const values of [
      [150_000],
      [150_000, 150_000],
      [-150_000, -150_000],
      [0],
      [1],
      [-1],
      [99_999_999, 99_999_998],
      [-99_999_999, 99_999_999],
      [9_420_011, 9_420_012],
    ]) {
      const {ticks, y, base} = valueScale(values, {zero});
      const where = `${values.join()} ${zero}`;
      for (const cents of values) {
        expect(y(cents), where).toBeGreaterThanOrEqual(0);
        expect(y(cents), where).toBeLessThanOrEqual(PLOT_HEIGHT);
      }
      expect(ticks.length, where).toBeGreaterThanOrEqual(4);
      expect(ticks.length, where).toBeLessThanOrEqual(6);
      const nearest = Math.min(...ticks.map(Math.abs));
      expect(Math.abs(base), where).toBe(nearest);
      if (zero === 'always') expect(base, where).toBe(0);
    }
});

test('an axis for payments ends at a round amount above the largest one', () => {
  const {ticks, y} = paymentScale([1_240, 1_310, 2_999], 10);
  const top = axisTicks(0, 2_999).pop()!;
  expect(top).toBeGreaterThan(29.99);
  expect(ticks[ticks.length - 1]).toBe(top * 100);
  expect(y(ticks[ticks.length - 1])).toBe(10);
  expect(y(2_999)).toBeGreaterThan(10);
});

test('an axis label states the amount of its line', () => {
  const labels = (cents: number[], wide: boolean) => axisLabels(cents, 'EUR', wide);
  expect(labels([0, 50_000, 100_000, 150_000], false)).toEqual(['€0', '€500', '€1k', '€1.5k']);
  expect(labels([0, 50_000, 100_000, 150_000], true)).toEqual(['€0', '€500', '€1,000', '€1,500']);
  expect(labels([942_000, 942_100, 942_200], false)).toEqual(['€9,420', '€9,421', '€9,422']);
  expect(labels([9_350_000, 9_375_000, 9_400_000], false)).toEqual([
    '€93,500',
    '€93,750',
    '€94,000',
  ]);
  expect(labelled([700])).toEqual([0, 5, 10, 15]);
});

test('the highest place of a line over a stretch is where it enters or leaves it, or a point inside', () => {
  const x = (index: number) => index * 100;
  const y = (cents: number) => 100 - cents;
  const line = [20, 20, 80, 80, 0].map((cents, index) => ({index, cents}));
  const over = (from: number, to: number) => Math.min(...heightsBetween(line, [from, to], x, y));
  expect(over(10, 90)).toBe(80);
  expect(over(110, 150)).toBeCloseTo(50, 3);
  expect(over(150, 390)).toBe(20);
  expect(over(350, 400)).toBeCloseTo(60, 3);
  expect(over(380, 500)).toBeGreaterThan(80);
  expect(over(450, 500)).toBe(Infinity);
});
