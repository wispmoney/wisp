import {type Locator, type Page} from '@playwright/test';

import {openCatalogue as openSections} from './catalogue';

export const PHONE = {width: 390, height: 844};
export const WIDE = {width: 1280, height: 900};
export const THEMES = ['light', 'dark'] as const;

export const openCatalogue = (page: Page, theme?: (typeof THEMES)[number]) =>
  openSections(page, {
    sections: ['line-chart', 'period-bars', 'data-tables', 'report-scope'],
    theme,
  });

export const line = (page: Page, state: string) => page.locator(`[data-line="${state}"]`);
export const bars = (page: Page, state: string) => page.locator(`[data-bars="${state}"]`);
export const slider = (part: Locator) => part.getByRole('slider');
export const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', {name, exact: true});
export const layer = (page: Page) => page.locator('[data-layer]');
