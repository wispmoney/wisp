// Pure modules' contracts: no page, so this uses Playwright's own `test` rather than the app fixtures.
import {expect, test} from '@playwright/test';

import {axisTicks, fittedTicks, spacedTicks} from '../../src/features/dashboard/utils/chart-axis';

test('a chart ruler takes four to six even steps from zero, with room over the tallest value and under the deepest', () => {
  expect(axisTicks(0, 40_000)).toEqual([0, 120, 240, 360, 480]);
  expect(axisTicks(0, 184_000)).toEqual([0, 500, 1000, 1500, 2000]);
  expect(axisTicks(-125_000, 310_000)).toEqual([-1600, -800, 0, 800, 1600, 2400, 3200]);
  expect(axisTicks(-50_000, -1_000)).toEqual([-600, -450, -300, -150, 0]);

  for (const [min, max] of [
    [0, 1],
    [0, 6_200],
    [0, 99_999_999],
    [-123_456_789, 0],
    [-3_000, 987_654],
    [0, 300_000],
  ]) {
    const ticks = axisTicks(min, max);
    const steps = ticks.length - 1;
    expect(steps, `${min}..${max}`).toBeGreaterThanOrEqual(4);
    expect(steps, `${min}..${max}`).toBeLessThanOrEqual(6);
    expect(ticks, `${min}..${max}`).toContain(0);
    const step = ticks[1] - ticks[0];
    ticks.forEach((tick, index) => expect(tick).toBeCloseTo(ticks[0] + index * step, 6));
    // An all-negative line tops out at zero.
    if (max > 0) expect(ticks[steps] * 100, `${min}..${max}`).toBeGreaterThan(max);
    else expect(ticks[steps]).toBe(0);
    if (min < 0) expect(ticks[0] * 100, `${min}..${max}`).toBeLessThan(min);
    else expect(ticks[0]).toBe(0);
  }
});

test('a balance line fits its ruler to its values in three to five round steps, and keeps zero in view near or below it', () => {
  // A high steady balance: the ruler hugs the line instead of starting at zero.
  expect(fittedTicks(1_210_000, 1_340_000)).toEqual([12000, 12500, 13000, 13500]);
  // A flat line sits inside a padded range.
  expect(fittedTicks(500_000, 500_000)).toEqual([4600, 4800, 5000, 5200, 5400]);
  // A card's balance below zero, and one that comes within a tenth of its top, start from zero.
  expect(fittedTicks(-80_000, 20_000)).toEqual(axisTicks(-80_000, 20_000));
  expect(fittedTicks(9_000, 100_000)).toEqual(axisTicks(9_000, 100_000));

  for (const [min, max] of [
    [1_210_000, 1_340_000],
    [500_000, 500_000],
    [12_000, 100_000],
    [99_000_000, 99_999_999],
    [1, 1],
  ]) {
    const ticks = fittedTicks(min, max);
    const steps = ticks.length - 1;
    expect(steps, `${min}..${max}`).toBeGreaterThanOrEqual(3);
    expect(steps, `${min}..${max}`).toBeLessThanOrEqual(5);
    expect(ticks[0] * 100, `${min}..${max}`).toBeLessThan(min);
    expect(ticks[0], `${min}..${max}`).toBeGreaterThanOrEqual(0);
    expect(ticks[steps] * 100, `${min}..${max}`).toBeGreaterThan(max);
  }
});

test('labels along an axis are spaced evenly back from the latest, kept whole inside the chart and 8px apart', () => {
  const placed = (ticks: ReturnType<typeof spacedTicks>) =>
    ticks.map(({index, anchor}) => `${index}:${anchor}`);
  const range = (count: number) => Array.from({length: count}, (_, index) => index);

  // Labels 30px wide on points 20px apart take every other point. The latest would overhang the right edge, so it
  // ends there, and the label before it, now too close, is left out.
  expect(placed(spacedTicks(range(10), (index) => 10 + 20 * index, 30, 195))).toEqual([
    '1:middle',
    '3:middle',
    '5:middle',
    '9:end',
  ]);
  // The earliest would overhang the left edge, so it starts there, and the label after it is left out.
  expect(placed(spacedTicks(range(9), (index) => 20 * index, 30, 300))).toEqual([
    '0:start',
    '4:middle',
    '6:middle',
    '8:middle',
  ]);
});
