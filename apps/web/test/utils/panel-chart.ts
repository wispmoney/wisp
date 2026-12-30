import type {FrameLocator, Locator, Page} from '@playwright/test';

export const themeColour = (scope: Page | FrameLocator, token: string) =>
  scope.locator('body').evaluate((body, name) => {
    const probe = document.createElement('i');
    probe.style.color = `var(--color-${name})`;
    body.append(probe);
    const {color} = getComputedStyle(probe);
    probe.remove();
    return color;
  }, token);

export const linesUnderPin = (chart: Locator) =>
  chart.evaluate((area) => {
    const pin = area.querySelector('[data-chart-pin]')!.getBoundingClientRect();
    const lines = area.querySelectorAll<SVGPathElement>(
      '[data-chart-line], path[stroke-dasharray]',
    );
    return [...lines].flatMap((line) => {
      const toScreen = line.getScreenCTM()!;
      const length = line.getTotalLength();
      return Array.from({length: 1001}, (_, i) =>
        line.getPointAtLength((length * i) / 1000).matrixTransform(toScreen),
      ).filter(({x, y}) => x > pin.left && x < pin.right && y > pin.top && y < pin.bottom);
    }).length;
  });
