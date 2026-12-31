import {type FrameLocator, type Locator, type Page, expect} from '@playwright/test';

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

export async function expectDotWhereFaintStarts(chart: Locator) {
  await expect(chart.locator('[data-chart-carried]')).toHaveCount(1);
  const {dot, faint, width} = await chart.evaluate((area) => {
    const {left, width} = area.getBoundingClientRect();
    const start = Number(area.querySelector('[data-chart-carried]')!.getAttribute('x'));
    const {width: drawn} = area.querySelector('svg')!.viewBox.baseVal;
    return {
      dot: area.querySelector('[data-chart-guide]')!.getBoundingClientRect().left - left,
      faint: (width * start) / drawn,
      width,
    };
  });
  expect(dot).toBeCloseTo(faint, 0);
  expect(dot).toBeLessThan(width - 1);
}
