import type {FrameLocator, Locator, Page} from '@playwright/test';

export const panelChart = (scope: Locator) => scope.locator('[data-slot="chart"]');

export const themeColour = (scope: Page | FrameLocator, token: string) =>
  scope.locator('body').evaluate((body, name) => {
    const probe = document.createElement('i');
    probe.style.color = `var(--color-${name})`;
    body.append(probe);
    const {color} = getComputedStyle(probe);
    probe.remove();
    return color;
  }, token);
