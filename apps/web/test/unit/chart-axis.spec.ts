// Pure modules' contracts: no page, so this uses Playwright's own `test` rather than the app fixtures.
import {expect, test} from '@playwright/test';

import {axisTicks} from '../../src/features/dashboard/utils/chart-axis';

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
