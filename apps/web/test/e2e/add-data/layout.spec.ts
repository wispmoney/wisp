import type {Page} from '@playwright/test';
import {BANK_LIST, type BankConnectionAspsp} from '@wisp/contracts';

import {addDataPage, expect, sidebar, test} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {mockApi} from '../../utils/api-mocks';
import {
  animationsSettled,
  atLargeText,
  boxOf,
  expectNoHorizontalOverflow,
  expectTheme,
  storeTheme,
} from '../../utils/layout';

const LONG_BANK = {
  name: 'Example Raiffeisenlandesbank Niederösterreich-Wien-Burgenland Genossenschaft',
  country: 'AT',
};
const LONGEST = [...BANK_LIST].sort((left, right) => right.name.length - left.name.length)[0];

async function expectWhole(page: Page) {
  const {root} = addDataPage(page);
  await animationsSettled(root);
  const check = async () => {
    await expectNoHorizontalOverflow(page);
    const cut = await root.evaluate((element) =>
      [...element.querySelectorAll<HTMLElement>('h1, p, [data-variant="primary"]')]
        .filter((part) => part.checkVisibility() && part.getBoundingClientRect().width > 0)
        .filter((part) => {
          const {left, right} = part.getBoundingClientRect();
          if (getComputedStyle(part).textOverflow === 'ellipsis') return false;
          return left < 0 || right > window.innerWidth || part.scrollWidth > part.clientWidth + 1;
        })
        .map((part) => part.textContent),
    );
    expect(cut).toEqual([]);
  };
  await check();
  await atLargeText(page, check);
}

test.describe('Add data', () => {
  // Playwright: page.route misses requests a service worker answers.
  test.use({serviceWorkers: 'block'});

  test.beforeEach(async ({page, freshAccount: _account}) => {
    await mockApi<BankConnectionAspsp[]>(page, '**/bank-connections/aspsps', [LONG_BANK]);
  });

  for (const {width, theme} of [
    {width: 320, theme: 'dark'},
    {width: 390, theme: 'light'},
    {width: 1000, theme: 'dark'},
    {width: 1440, theme: 'light'},
  ] as const)
    test(`shows every step whole with long bank names at ${width}px in ${theme}, also with 150% text`, async ({
      page,
    }) => {
      test.setTimeout(45_000);
      await page.setViewportSize({width, height: 800});
      await storeTheme(page, theme);
      await page.goto('/accounts');
      await expectTheme(page, theme);
      await sidebar(page).addData.click();
      const {root, start, heading, connect, importStatements, back} = addDataPage(page);
      await expect(start).toBeFocused();
      await expectWhole(page);
      await expectAccessible(page);

      await connect.click();
      await expect(heading('Find your bank')).toBeFocused();
      await root.getByRole('option', {name: LONG_BANK.name}).click();
      await expect(heading(`Connect ${LONG_BANK.name}`)).toBeFocused();
      await expectWhole(page);
      await expectAccessible(page);
      await back.click();
      await back.click();

      await importStatements.click();
      await expect(heading('Which bank is the file from?')).toBeFocused();
      await expectWhole(page);
      await root.getByRole('searchbox').fill(LONGEST.name.slice(0, 12));
      await root.getByRole('button', {name: LONGEST.name}).click();
      await expect(heading('Import a file')).toBeFocused();
      await expectWhole(page);

      await page.goto('/add-data?step=file&bank=ing-nl');
      await expect(root.getByText('Netherlands', {exact: true})).toBeVisible();
      await expectWhole(page);
    });

  test('at 1440px the title keeps its height from step to step, and the step stays when the window narrows', async ({
    page,
  }) => {
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto('/add-data?step=bank');
    const {root, heading} = addDataPage(page);
    const top = async (name: string) => {
      await animationsSettled(root);
      return (await boxOf(heading(name))).y;
    };
    await expect(heading('Which bank is the file from?')).toBeVisible();
    const titleAt = await top('Which bank is the file from?');
    await page.goto(`/add-data?step=connect&country=AT&bank=${encodeURIComponent('Example Bank')}`);
    await expect(heading('Connect Example Bank')).toBeVisible();
    expect(await top('Connect Example Bank')).toBe(titleAt);

    await page.goto('/add-data?step=find');
    await expect(heading('Find your bank')).toBeVisible();
    expect(await top('Find your bank')).toBe(titleAt);
    const search = root.getByRole('combobox', {name: 'Search all banks'});
    await search.fill('Example Raif');
    await page.setViewportSize({width: 999, height: 900});
    await expect(search).toHaveValue('Example Raif');
    await expect(root.getByRole('option')).toHaveCount(1);
  });

  test('"What happens with your data" opens over a step and gives it back as it was', async ({
    page,
  }) => {
    await page.goto('/add-data?step=find');
    const {root} = addDataPage(page);
    const search = root.getByRole('combobox', {name: 'Search all banks'});
    await search.fill('Example');
    const opener = root.getByRole('button', {name: 'What happens with your data'});
    await opener.click();
    const sheet = page.getByRole('dialog', {name: 'What happens with your data'});
    await expect(sheet).toContainText('Questions? Write to support@wispmoney.com.');
    await expect(sheet.getByRole('link', {name: 'Privacy notice'})).toHaveAttribute(
      'href',
      '/privacy',
    );
    await expectAccessible(page);
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(opener).toBeFocused();
    await expect(search).toHaveValue('Example');
  });
});
