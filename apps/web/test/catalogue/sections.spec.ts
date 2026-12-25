import {expect, test} from '@playwright/test';

import {openCatalogue} from '../utils/catalogue';

const headings = 'section > h2';

test('the catalogue shows only the sections its address asks for', async ({page}) => {
  await openCatalogue(page, {sections: ['wordmark', 'tabs']});
  await expect(page.locator(headings)).toHaveText(['Wordmark', 'Tabs']);
});

for (const [asked, unknown] of [
  ['wordmrk', 'wordmrk'],
  ['wordmark,tbas', 'tbas'],
  ['', ''],
])
  test(`an address that asks for "${asked}" names the section that does not exist and shows no catalogue`, async ({
    page,
  }) => {
    await page.goto(`/catalogue.html?section=${asked}`);
    await expect(page.getByText(`The catalogue has no section "${unknown}".`)).toBeVisible();
    await expect(page.locator(headings)).toHaveCount(0);
  });
