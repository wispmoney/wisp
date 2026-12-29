import {expect, test} from '@playwright/test';

import {CATALOGUE_SECTIONS, openCatalogue} from '../utils/catalogue';

const headings = 'section > h2';

test('the catalogue shows only the sections its address asks for', async ({page}) => {
  await openCatalogue(page, {sections: ['wordmark', 'tabs']});
  await expect(page.locator(headings)).toHaveText(['Logo', 'Tabs']);
});

test('the list of sections the tests go through names every section the catalogue shows', async ({
  page,
}) => {
  await openCatalogue(page, {onlyHeadings: true});
  const shown = await page.locator(`${headings}[id]`).evaluateAll((all) => all.map(({id}) => id));
  expect([...CATALOGUE_SECTIONS].sort()).toEqual(shown.sort());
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
