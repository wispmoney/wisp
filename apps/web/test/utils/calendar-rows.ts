import type {Page} from '@playwright/test';

import {calendar} from './upcoming';

export const rowHeights = (page: Page) =>
  calendar(page).evaluate((days) =>
    getComputedStyle(days)
      .gridTemplateRows.split(' ')
      .map((height) => Math.round(parseFloat(height))),
  );
