import {type Page, expect} from '@playwright/test';

export function toDo(page: Page) {
  const button = page.getByRole('button', {name: /^To do(,|$)/});
  const panel = page.getByRole('dialog', {name: 'To do', exact: true});
  // Base UI: hides the page behind an open layer from assistive technology.
  const behind = page.getByRole('button', {name: /^To do(,|$)/, includeHidden: true});
  return {
    button,
    icon: behind.locator('svg'),
    dot: behind.locator('i'),
    panel,
    rows: panel.getByRole('listitem'),
    open: async () => {
      await button.click();
      await expect(panel).toBeVisible();
    },
  };
}
