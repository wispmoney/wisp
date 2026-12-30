import type {FrameLocator, Locator, Page} from '@playwright/test';

import {boxOf} from './layout';

export const themeColour = (scope: Page | FrameLocator, token: string) =>
  scope.locator('body').evaluate((body, name) => {
    const probe = document.createElement('i');
    probe.style.color = `var(--color-${name})`;
    body.append(probe);
    const {color} = getComputedStyle(probe);
    probe.remove();
    return color;
  }, token);

export async function linesUnderPin(chart: Locator) {
  const pin = await boxOf(chart.locator('[data-chart-pin]'));
  const lines = chart.locator('[data-chart-line]').or(chart.getByTestId('usual-line'));
  return lines.evaluateAll(
    (paths, {x: left, y: top, width, height}) =>
      (paths as SVGPathElement[]).flatMap((line) => {
        const toScreen = line.getScreenCTM()!;
        const length = line.getTotalLength();
        return Array.from({length: 101}, (_, i) =>
          line.getPointAtLength((length * i) / 100).matrixTransform(toScreen),
        ).filter(({x, y}) => x > left && x < left + width && y > top && y < top + height);
      }).length,
    pin,
  );
}
