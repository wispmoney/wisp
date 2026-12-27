import type {Locator, Page} from '@playwright/test';

import {OCTOBER_NOW, lateSavingsHome} from '../../data/home-bank-data.data';
import {expect, filterPanel, home, test, transactionList} from '../../fixtures';
import {outlineFaults} from '../../utils/focus';
import {animationsSettled, boxOf, expectLoaded, expectTheme, storeTheme} from '../../utils/layout';
import {coloursIn, isLike, tokenOf} from '../../utils/pixels';
import {openFirstDetails, openTransactions} from '../../utils/transaction-details';

test.use({timezoneId: 'Europe/Amsterdam'});

async function expectFieldOutline(input: Locator) {
  const field = input.locator('xpath=ancestor::*[@data-field][1]');
  await expect(field).toHaveCSS('outline-style', 'solid');
  const [drawn, expected] = await field.evaluate((element) => {
    const probe = document.createElement('span');
    probe.style.outline = 'var(--focus-width) solid var(--color-action)';
    document.body.append(probe);
    const looks = [element, probe].map((node) => {
      const {outlineWidth, outlineColor} = getComputedStyle(node);
      return {outlineWidth, outlineColor};
    });
    probe.remove();
    return looks;
  });
  expect(drawn).toEqual(expected);
}

for (const width of [1440, 390]) {
  for (const theme of ['light', 'dark'] as const) {
    test.describe(`at ${width}px in ${theme}`, () => {
      test.use({viewport: {width, height: 900}});

      test('the focused From date field shows an outline', async ({page, bankData}) => {
        await page.clock.setFixedTime(new Date('2026-10-15T12:00:00Z'));
        await bankData({
          accounts: [
            {
              transactions: [
                {amount: '-12.50', bookingDate: '2026-10-05', description: 'Example Shop'},
              ],
            },
          ],
        });
        await storeTheme(page, theme);
        await page.goto('/transactions');
        await expectTheme(page, theme);
        const filter = await filterPanel(page).open('Dates');
        // Browsers: show focus on an element reached by keyboard.
        await filter.getByLabel('To', {exact: true}).focus();
        await page.keyboard.press('Shift+Tab');
        const from = filter.getByLabel('From', {exact: true});
        await expect(from).toBeFocused();
        await expectFieldOutline(from);
      });

      test('the verification code field shows an outline', async ({
        page,
        unverifiedAccount: _account,
      }) => {
        await storeTheme(page, theme);
        await page.goto('/verify-email');
        await expectTheme(page, theme);
        const code = page.getByRole('textbox', {name: '6-digit verification code'});
        await code.focus();
        await expectFieldOutline(code);
      });
    });
  }
}

const findCategoryInFilters = async (page: Page) => {
  await openTransactions(page);
  const filter = await filterPanel(page).open('Category');
  return filter.getByRole('combobox', {name: 'Find category'});
};
const findCategoryInDetails = async (page: Page) => {
  const {category, findCategory} = await openFirstDetails(page);
  await category.click();
  return findCategory;
};

const RINGS_AT_AN_EDGE: Record<string, {width: number; open: (page: Page) => Promise<Locator>}> = {
  'Find category in Filters on a phone': {width: 390, open: findCategoryInFilters},
  'Find category in Filters on a desktop': {width: 1440, open: findCategoryInFilters},
  'Find category in the details on a phone': {width: 390, open: findCategoryInDetails},
  'Find category in the details on a desktop': {width: 1440, open: findCategoryInDetails},
  'More on Transactions on a phone': {
    width: 390,
    open: async (page) => {
      await openTransactions(page);
      return transactionList(page).more;
    },
  },
  'Settings on Home on a tablet': {
    width: 834,
    open: async (page) => {
      await page.goto('/');
      await expect(home(page).figure).toBeVisible();
      return page.getByRole('main').getByRole('link', {name: 'Settings', exact: true});
    },
  },
};

const BACK_OF_SETTINGS: Record<string, string> = {
  Settings: '/settings/data',
  Home: '/settings',
};

const A_CSS_PIXEL = 2;
const WHOLE_EDGE = 2 * A_CSS_PIXEL * A_CSS_PIXEL;

async function ringThickness(page: Page, control: Locator) {
  const field = control.locator('xpath=ancestor::*[@data-field][1]');
  const {x, y, width, height} = await boxOf((await field.count()) > 0 ? field : control);
  const ring = await tokenOf(page, 'action');
  const drawnFrom = async (top: number) =>
    (
      await coloursIn(page, {
        x: Math.round(x + width / 2),
        y: Math.round(top),
        width: 1,
        height: 12,
      })
    ).filter((pixel) => isLike(pixel, ring)).length;
  return {top: await drawnFrom(Math.max(0, y - 6)), bottom: await drawnFrom(y + height - 6)};
}

test.describe('where a scroll area begins', () => {
  test.use({deviceScaleFactor: A_CSS_PIXEL});

  for (const [name, {width, open}] of Object.entries(RINGS_AT_AN_EDGE))
    for (const theme of ['light', 'dark'] as const)
      test(`${name} has an outline as thick above as below in ${theme}`, async ({
        page,
        bankData,
      }) => {
        await storeTheme(page, theme);
        await page.setViewportSize({width, height: 700});
        await page.clock.setFixedTime(OCTOBER_NOW);
        for (const bank of lateSavingsHome()) await bankData(bank);
        const control = await open(page);
        // Browsers: show focus on an element reached by keyboard.
        await page.keyboard.press('Shift');
        await control.focus();
        await animationsSettled(page.locator('body'));
        const {top, bottom} = await ringThickness(page, control);
        expect(top).toBeGreaterThanOrEqual(4);
        expect(Math.abs(top - bottom)).toBeLessThan(A_CSS_PIXEL);
      });

  for (const [name, path] of Object.entries(BACK_OF_SETTINGS))
    for (const theme of ['light', 'dark'] as const)
      test(`Back to ${name} from ${path} on a phone shows its whole outline in ${theme}`, async ({
        page,
        bankData,
      }) => {
        await storeTheme(page, theme);
        await page.setViewportSize({width: 390, height: 844});
        await page.clock.setFixedTime(OCTOBER_NOW);
        for (const bank of lateSavingsHome()) await bankData(bank);
        await page.goto(path);
        const control = page.getByRole('button', {name, exact: true});
        await expectLoaded(page);
        // Browsers: show focus on an element reached by keyboard.
        await page.keyboard.press('Shift');
        await control.focus();
        await animationsSettled(page.locator('body'));
        const {top, bottom} = await ringThickness(page, control);
        // Chromium: draws a 2.5 px outline 2 px thick.
        expect(top).toBeGreaterThanOrEqual(WHOLE_EDGE);
        expect(bottom).toBe(top);
      });
});

test.describe('with a touch screen and a keyboard', () => {
  test.use({hasTouch: true, isMobile: true});

  for (const {width, theme} of [
    {width: 390, theme: 'dark'},
    {width: 1180, theme: 'light'},
  ] as const)
    test(`at ${width}px in ${theme}, each choice of In totals shows its whole outline`, async ({
      page,
      bankData,
    }) => {
      await storeTheme(page, theme);
      await page.setViewportSize({width, height: 820});
      await page.clock.setFixedTime(OCTOBER_NOW);
      for (const bank of lateSavingsHome()) await bankData(bank);
      const details = await openFirstDetails(page);
      await details.inTotals.click();
      await expect(details.totalsChoices).toHaveCount(3);
      await animationsSettled(page.locator('body'));
      const {seen, faults} = await outlineFaults(page, 10);
      expect(faults).toEqual([]);
      expect(seen).toBeGreaterThanOrEqual(5);
    });
});
