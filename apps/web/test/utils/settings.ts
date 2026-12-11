import type {Locator, Page} from '@playwright/test';

/** Settings itself, the dialog every Settings address opens over a page. */
export const settingsDialog = (page: Page) => page.getByRole('dialog', {name: 'Settings'});

/** A dialog or drawer opened over Settings, such as a confirmation; Settings stays open underneath it. */
export const overSettings = (page: Page) =>
  page.getByRole('dialog').and(page.locator(':not([data-testid="settings-dialog"])'));

/** Clicks a switch row by its bottom-left corner, on its status line and away from the switch. */
export async function clickSwitchRowCorner(row: Locator) {
  const box = (await row.boundingBox())!;
  await row.click({position: {x: 4, y: box.height - 6}});
}
