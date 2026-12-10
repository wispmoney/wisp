import type {Page} from '@playwright/test';

/** Settings itself, the dialog every Settings address opens over a page. */
export const settingsDialog = (page: Page) => page.getByRole('dialog', {name: 'Settings'});

/** A dialog or drawer opened over Settings, such as a confirmation; Settings stays open underneath it. */
export const overSettings = (page: Page) =>
  page.getByRole('dialog').and(page.locator(':not([data-testid="settings-dialog"])'));
