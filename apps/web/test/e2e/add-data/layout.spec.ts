import type {Locator, Page} from '@playwright/test';
import {BANK_LIST, type BankConnectionAspsp} from '@wisp/contracts';

import {addDataSheet, expect, profileSettings, sidebar, test} from '../../fixtures';
import {mockApi} from '../../utils/api-mocks';
import {
  animationsSettled,
  boxOf,
  expectNoHorizontalOverflow,
  expectTheme,
  storeTheme,
} from '../../utils/layout';
import {themeColour} from '../../utils/panel-chart';

const LONG_BANK = {
  name: 'Example Raiffeisenlandesbank Niederösterreich-Wien-Burgenland Genossenschaft',
  country: 'AT',
};

const ROW_SURFACE_BLEED = 6;

async function returnFromBank(page: Page, result: 'cancelled' | 'error') {
  await page.goto('/settings/profile');
  await expect(profileSettings(page).changeName).toBeVisible();
  await page.evaluate(
    (bank) => sessionStorage.setItem('wisp-connecting-bank', JSON.stringify(bank)),
    LONG_BANK,
  );
  await page.goto(`/accounts?result=${result}`);
  const sheet = addDataSheet(page).root;
  await expect(sheet.getByText(LONG_BANK.name).first()).toBeVisible();
  await animationsSettled(sheet);
  return sheet;
}

async function expectInside(page: Page, sheet: Locator) {
  await expectNoHorizontalOverflow(page);
  const viewport = page.viewportSize()!;
  const box = await boxOf(sheet);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(Math.round(box.x + box.width)).toBeLessThanOrEqual(viewport.width);
  expect(await sheet.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  const scroller = await boxOf(addDataSheet(page).scroller);
  expect(scroller.y + scroller.height).toBeLessThanOrEqual(viewport.height + 0.5);
  const outside = await sheet.evaluate(
    (element, {sheetBox, height, bleed}) =>
      [...element.querySelectorAll<HTMLElement>('button, [role="button"]')]
        .filter((button) => button.checkVisibility() && button.getBoundingClientRect().width > 0)
        .filter((button) => {
          const scroller = button.closest('[data-popup-body]');
          if (!scroller) return true;
          const [own, view] = [button.getBoundingClientRect(), scroller.getBoundingClientRect()];
          return own.bottom <= view.bottom + 0.5 && own.top >= view.top - 0.5;
        })
        .filter((button) => {
          const own = button.getBoundingClientRect();
          return (
            own.x < sheetBox.x ||
            own.right > sheetBox.x + sheetBox.width + 0.5 ||
            own.bottom > height + 0.5 ||
            button.scrollWidth > button.clientWidth + bleed
          );
        })
        .map((button) => button.textContent ?? button.getAttribute('aria-label')),
    {sheetBox: box, height: viewport.height, bleed: ROW_SURFACE_BLEED},
  );
  expect(outside).toEqual([]);
  const title = await boxOf(sheet.getByRole('heading').first());
  expect(title.x + title.width).toBeLessThanOrEqual(box.x + box.width);
}

const expectOnPaper = async (sheet: Locator) =>
  expect(sheet).toHaveCSS('background-color', await themeColour(sheet.page(), 'paper'));

async function openAddData(page: Page, theme: 'light' | 'dark') {
  await page.goto('/accounts');
  await expectTheme(page, theme);
  await sidebar(page).addData.click();
  const sheet = addDataSheet(page).root;
  await expect(sheet.getByRole('heading', {name: 'Add data'})).toBeVisible();
  await animationsSettled(sheet);
  await expectInside(page, sheet);
  return sheet;
}

test.describe('Add data sheet layout', () => {
  // Playwright: page.route misses requests a service worker answers.
  test.use({serviceWorkers: 'block'});

  test.beforeEach(async ({page, freshAccount: _account}) => {
    await mockApi<BankConnectionAspsp[]>(page, '**/bank-connections/aspsps', [LONG_BANK]);
  });

  for (const {width, height, edges} of [
    {width: 320, height: 568, edges: {left: 0, right: 320, bottom: 568}},
    {width: 390, height: 844, edges: {left: 0, right: 390, bottom: 844}},
    {width: 1440, height: 900, edges: {right: 1440 - 8, top: 8, bottom: 900 - 8}},
  ])
    for (const theme of ['light', 'dark'] as const)
      test.describe(`at ${width}px in ${theme}`, () => {
        test.beforeEach(async ({page}) => {
          await page.setViewportSize({width, height});
          await storeTheme(page, theme);
        });

        test('keeps Add data and every file import step inside the sheet with a long bank name', async ({
          page,
        }) => {
          const sheet = await openAddData(page, theme);
          await expectOnPaper(sheet);
          const box = await boxOf(sheet);
          expect({
            left: Math.round(box.x),
            right: Math.round(box.x + box.width),
            top: Math.round(box.y),
            bottom: Math.round(box.y + box.height),
          }).toMatchObject(edges);
          await sheet.getByRole('button', {name: /^Import a statement file/}).click();
          await expect(
            sheet.getByRole('heading', {name: 'Which bank is the file from?'}),
          ).toBeVisible();
          await expectInside(page, sheet);
          const longest = [...BANK_LIST].sort(
            (left, right) =>
              right.name.length - left.name.length ||
              right.exportSteps.steps.join('').length - left.exportSteps.steps.join('').length,
          )[0];
          await sheet.getByRole('button', {name: /Change$/}).click();
          await expect(sheet.getByRole('heading', {name: 'Choose a country'})).toBeVisible();
          await expectInside(page, sheet);
          await sheet.getByRole('button', {name: 'Back'}).click();
          await sheet
            .getByRole('searchbox', {name: 'Search banks in every country'})
            .fill(longest.name.slice(0, 12));
          await sheet.getByRole('button', {name: longest.name}).click();
          await expect(sheet.getByRole('heading', {name: 'Import a file'})).toBeVisible();
          await expectInside(page, sheet);

          await sheet.getByRole('button', {name: 'Back'}).click();
          await sheet.getByRole('button', {name: 'Back'}).click();
          await expect(sheet.getByRole('heading', {name: 'Add data'})).toBeVisible();
        });

        test('keeps the bank connect step inside the sheet with a long bank name', async ({
          page,
        }) => {
          const sheet = await openAddData(page, theme);
          await sheet.getByRole('button', {name: /^Connect a bank/}).click();
          await sheet.getByRole('option', {name: LONG_BANK.name}).click();
          await expect(
            sheet.getByRole('button', {name: `Continue to ${LONG_BANK.name}`}),
          ).toBeVisible();
          await expectInside(page, sheet);
          await expectOnPaper(sheet);
        });

        for (const [result, outcome] of [
          ['cancelled', 'unfinished'],
          ['error', 'failed'],
        ] as const)
          test(`keeps the ${outcome} step back from the bank inside the sheet with a long bank name`, async ({
            page,
          }) => {
            const returned = await returnFromBank(page, result);
            await expectTheme(page, theme);
            await expect(returned.getByRole('heading').first()).toContainText(LONG_BANK.name);
            await expectInside(page, returned);
            await page.keyboard.press('Escape');
            await expect(returned).toBeHidden();
          });
      });
});
