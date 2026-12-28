import {expect, test} from 'vitest';

import {axisTicks, spacedTicks} from '../../src/components/charts/chart-axis';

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
    if (max > 0) expect(ticks[steps] * 100, `${min}..${max}`).toBeGreaterThan(max);
    else expect(ticks[steps]).toBe(0);
    if (min < 0) expect(ticks[0] * 100, `${min}..${max}`).toBeLessThan(min);
    else expect(ticks[0]).toBe(0);
  }
});

test('labels along an axis are spaced evenly back from the latest, kept whole inside the chart and 8px apart', () => {
  const placed = (ticks: ReturnType<typeof spacedTicks>) =>
    ticks.map(({index, anchor}) => `${index}:${anchor}`);
  const range = (count: number) => Array.from({length: count}, (_, index) => index);

  expect(placed(spacedTicks(range(10), (index) => 10 + 20 * index, 30, 195))).toEqual([
    '1:middle',
    '3:middle',
    '5:middle',
    '9:end',
  ]);
  expect(placed(spacedTicks(range(9), (index) => 20 * index, 30, 300))).toEqual([
    '0:start',
    '4:middle',
    '6:middle',
    '8:middle',
  ]);
});
