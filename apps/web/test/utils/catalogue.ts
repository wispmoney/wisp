import {type Page, expect} from '@playwright/test';

type Options = {sections?: readonly string[]; theme?: 'light' | 'dark'};

const LAST_SECTION = 'notices';

export async function openCatalogue(page: Page, {sections, theme = 'light'}: Options = {}) {
  const only = sections ? `&section=${sections.join()}` : '';
  await page.goto(`/catalogue.html?theme=${theme}${only}`);
  const unknown = page.getByText('The catalogue has no section');
  await page.locator('section > h2').or(unknown).first().waitFor();
  await expect(unknown).toBeHidden();
  for (const id of sections ?? [LAST_SECTION])
    await expect(page.locator(`section > h2[id="${id}"]`)).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}
