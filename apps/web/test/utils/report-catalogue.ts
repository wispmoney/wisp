import {type Locator, type Page} from '@playwright/test';

export const PHONE = {width: 390, height: 844};
export const WIDE = {width: 1280, height: 900};
export const THEMES = ['light', 'dark'] as const;

export const line = (page: Page, state: string) => page.locator(`[data-line="${state}"]`);
export const bars = (page: Page, state: string) => page.locator(`[data-bars="${state}"]`);
export const slider = (part: Locator) => part.getByRole('slider');
export const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', {name, exact: true});
export const layer = (page: Page) => page.locator('[data-layer]');
