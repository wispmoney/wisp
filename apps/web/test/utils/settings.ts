import type {Locator, Page} from '@playwright/test';

export const settingsDialog = (page: Page) => page.getByRole('dialog', {name: 'Settings'});

export const overSettings = (page: Page) =>
  page.getByRole('dialog').and(page.locator(':not([data-testid="settings-dialog"])'));

export async function clickSwitchRowCorner(row: Locator) {
  const box = (await row.boundingBox())!;
  await row.click({position: {x: 4, y: box.height - 6}});
}
