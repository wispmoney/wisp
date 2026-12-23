import type {Locator, Page} from '@playwright/test';

import {OCTOBER_NOW, lateSavingsHome} from '../../data/home-bank-data.data';
import {
  bulkEditing,
  expect,
  filterPanel,
  home,
  test,
  transactionDetails,
  transactionList,
  transactionRow,
} from '../../fixtures';
import {outlineFaults} from '../../utils/focus';
import {
  animationsSettled,
  atLargeText,
  expectLoaded,
  expectTheme,
  storeTheme,
} from '../../utils/layout';
import {openBankDetails} from '../../utils/transaction-details';

test.use({timezoneId: 'Europe/Amsterdam'});

async function expectFocusOutline(mark: Locator) {
  await expect(mark).toHaveCSS('outline-style', 'solid');
  await expect(mark).toHaveCSS('outline-width', '2px');
  await expect
    .poll(() =>
      mark.evaluate((element) => {
        const probe = document.createElement('span');
        probe.style.color = 'var(--color-ring)';
        document.body.append(probe);
        const ring = getComputedStyle(probe).color;
        probe.remove();
        return getComputedStyle(element).outlineColor === ring;
      }),
    )
    .toBe(true);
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
        const field = from.locator('xpath=ancestor::*[@data-field][1]');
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
      });

      test('the active slot of the verification code shows an outline', async ({
        page,
        unverifiedAccount: _account,
      }) => {
        await storeTheme(page, theme);
        await page.goto('/verify-email');
        await expectTheme(page, theme);
        const code = page.getByRole('textbox', {name: '6-digit verification code'});
        await code.focus();
        await code.pressSequentially('12');
        const slots = page.locator('[data-input-otp-container] > div:first-child > div');
        await expectFocusOutline(slots.nth(2));
      });
    });
  }
}

const listed = async (page: Page, path = '/transactions') => {
  await page.goto(path);
  await expect(transactionList(page).rows.first()).toBeVisible();
};
const detailsOf = async (page: Page) => {
  await listed(page);
  await transactionRow(page, 'Example Bookshop').open.click();
  return transactionDetails(page);
};

const SCREENS: Record<string, {least: number; open: (page: Page) => Promise<void>}> = {
  Home: {
    least: 12,
    open: async (page) => {
      await page.goto('/');
      await expect(home(page).figure).toBeVisible();
    },
  },
  Transactions: {least: 12, open: (page) => listed(page)},
  'the search results': {least: 8, open: (page) => listed(page, '/transactions?search=Example')},
  'the Amount filter': {
    least: 4,
    open: async (page) => {
      await listed(page);
      await filterPanel(page).trigger.click();
      await filterPanel(page).open('Amount');
    },
  },
  'the details': {
    least: 5,
    open: async (page) => {
      const {bankDetails} = await detailsOf(page);
      await expect(bankDetails).toBeVisible();
    },
  },
  'the category step': {
    least: 3,
    open: async (page) => {
      const {category, findCategory} = await detailsOf(page);
      await category.click();
      await expect(findCategory).toBeVisible();
    },
  },
  'the note step': {
    least: 3,
    open: async (page) => {
      const {note, noteText} = await detailsOf(page);
      await note.click();
      await expect(noteText).toBeVisible();
    },
  },
  'the list while selecting': {
    least: 8,
    open: async (page) => {
      await listed(page);
      await bulkEditing(page).start.click();
      await transactionRow(page, 'Example Bookshop').open.click();
      await expect(bulkEditing(page).category).toBeVisible();
    },
  },
  'the category layer of a bulk edit': {
    least: 3,
    open: async (page) => {
      await listed(page);
      const {start, category} = bulkEditing(page);
      await start.click();
      await transactionRow(page, 'Example Bookshop').open.click();
      await category.click();
      await expect(page.getByRole('combobox', {name: 'Find category'})).toBeVisible();
    },
  },
};

const TEXT = {
  usual: (_page: Page, check: () => Promise<void>) => check(),
  '150%': atLargeText,
};
const SIZES = [320, 390, 834, 1440].flatMap((width) =>
  Object.entries(TEXT).map(([text, at]) => ({width, text, at})),
);

for (const {width, text, at} of SIZES)
  for (const [screen, {least, open}] of Object.entries(SCREENS))
    test(`at ${width}px and ${text} text, every control on ${screen} shows Wisp's whole outline, at rest and after scrolling`, async ({
      page,
      bankData,
    }) => {
      test.slow();
      await page.setViewportSize({width, height: 700});
      await page.clock.setFixedTime(OCTOBER_NOW);
      for (const bank of lateSavingsHome()) await bankData(bank);
      await open(page);
      await expectLoaded(page);
      await animationsSettled(page.locator('body'));
      await at(page, async () => {
        const {seen, faults} = await outlineFaults(page, 40);
        expect(faults).toEqual([]);
        expect(seen).toBeGreaterThanOrEqual(least);
      });
    });

test.describe('with a touch screen and a keyboard', () => {
  test.use({hasTouch: true, isMobile: true});

  for (const {width, theme} of [
    {width: 390, theme: 'dark'},
    {width: 1180, theme: 'light'},
  ] as const)
    for (const [opener, save] of [
      ['In totals', 'Leave out of totals'],
      ['Mark as own transfer', 'Mark as own transfer'],
    ])
      test(`at ${width}px in ${theme}, ${save} in the details shows its outline outside its fill`, async ({
        page,
        bankData,
      }) => {
        await storeTheme(page, theme);
        await page.setViewportSize({width, height: 820});
        await page.clock.setFixedTime(OCTOBER_NOW);
        for (const bank of lateSavingsHome()) await bankData(bank);
        const details = await detailsOf(page);
        await openBankDetails(page);
        await details.root.getByRole('button', {name: opener}).click();
        const button = details.button(save);
        await expect(button).toHaveAttribute('data-variant', 'primary');
        await animationsSettled(page.locator('body'));
        const {seen, faults} = await outlineFaults(page, 10);
        expect(faults).toEqual([]);
        expect(seen).toBeGreaterThanOrEqual(3);
      });
});
