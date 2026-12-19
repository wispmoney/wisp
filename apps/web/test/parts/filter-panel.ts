import type {Page} from '@playwright/test';

export function filterPanel(page: Page) {
  const trigger = page.getByRole('button', {name: /^Filter and sort/});
  const back = page.getByRole('button', {name: 'Back to filters'});
  const root = page
    .getByRole('dialog')
    .filter({has: page.getByRole('searchbox', {name: 'Search filters'}).or(back)});
  const list = root.getByRole('group', {name: /^Filter and sort/});
  return {
    trigger,
    root,
    list,
    pane: root
      .getByRole('group')
      .filter({hasNot: list.getByRole('searchbox')})
      .last(),
    async open(label: string, title = label) {
      // Radix: keeps a closed panel on screen, marked `data-state="closed"`, until its fade ends.
      if (!(await root.and(page.locator('[data-state="open"]')).isVisible())) await trigger.click();
      if (await back.isVisible()) await back.click();
      const row = root.getByRole('button', {name: new RegExp(`^${label}`)});
      if ((await row.getAttribute('aria-expanded')) !== 'true') await row.click();
      await root.getByRole('heading', {name: title, exact: true, level: 2}).waitFor();
      return root;
    },
    async close() {
      const show = root.getByRole('button', {name: /^Show (\d+ )?transactions?$/});
      if (await show.isVisible()) await show.click();
      else await page.keyboard.press('Escape');
      await root.waitFor({state: 'hidden'});
    },
  };
}
