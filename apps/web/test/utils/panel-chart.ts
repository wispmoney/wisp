import type {Locator, Page} from '@playwright/test';

import {expect} from '../fixtures';
import {animationsSettled, boxOf} from './layout';

/** A properties panel's bar chart: its bars, value axis and labels. */
export const panelChart = (scope: Locator) => scope.locator('[data-slot="chart"]');
export const chartBars = (scope: Locator) =>
  panelChart(scope).locator('.recharts-bar-rectangle path');
export const valueTicks = (scope: Locator) =>
  panelChart(scope).locator('.recharts-yAxis-tick-labels text');

/** A theme colour as the browser computes it, to compare with a bar's fill. */
export const themeColour = (page: Page, token: string) =>
  page.evaluate((name) => {
    const probe = document.createElement('i');
    probe.style.color = `var(--color-${name})`;
    document.body.append(probe);
    const {color} = getComputedStyle(probe);
    probe.remove();
    return color;
  }, token);

/** The distinct fills of a chart's bars. */
export const barFills = (scope: Locator) =>
  chartBars(scope).evaluateAll((bars) => [
    ...new Set(bars.map((bar) => getComputedStyle(bar).fill)),
  ]);

/** Points at a bar, as a mouse inspecting the chart does. */
export async function inspectBar(page: Page, bar: Locator) {
  // A panel still sliding in would carry the bar away from the pointer.
  await animationsSettled(bar);
  const box = await boxOf(bar);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
}

/** Every axis label sits inside the chart and no two overlap. */
export async function expectAxisLabelsInside(scope: Locator) {
  const chart = await boxOf(panelChart(scope).locator('svg.recharts-surface'));
  for (const axis of ['xAxis', 'yAxis'] as const) {
    const labels = await Promise.all(
      (await panelChart(scope).locator(`.recharts-${axis}-tick-labels text`).all()).map(boxOf),
    );
    expect.soft(labels.length, `${axis} labels`).toBeGreaterThan(1);
    for (const box of labels) {
      expect.soft(box.x, `${axis} label left`).toBeGreaterThanOrEqual(chart.x - 0.5);
      expect
        .soft(box.x + box.width, `${axis} label right`)
        .toBeLessThanOrEqual(chart.x + chart.width + 0.5);
      expect.soft(box.y, `${axis} label top`).toBeGreaterThanOrEqual(chart.y - 0.5);
      expect
        .soft(box.y + box.height, `${axis} label bottom`)
        .toBeLessThanOrEqual(chart.y + chart.height + 0.5);
    }
    const sorted = [...labels].sort((a, b) => (axis === 'xAxis' ? a.x - b.x : a.y - b.y));
    for (const [at, box] of sorted.slice(1).entries()) {
      const before = sorted[at];
      if (axis === 'xAxis')
        expect.soft(box.x, 'x labels apart').toBeGreaterThan(before.x + before.width);
      else
        expect
          .soft(box.y, 'value labels apart')
          .toBeGreaterThanOrEqual(before.y + before.height - 0.5);
    }
  }
}
