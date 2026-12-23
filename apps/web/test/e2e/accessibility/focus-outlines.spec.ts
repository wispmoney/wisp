import type {Locator} from '@playwright/test';

import {OCTOBER_NOW, lateSavingsHome} from '../../data/home-bank-data.data';
import {
  expect,
  filterPanel,
  home,
  test,
  transactionDetails,
  transactionList,
  transactionRow,
} from '../../fixtures';
import {hiddenOutlines} from '../../utils/focus';
import {atLargeText, expectLoaded, expectTheme, storeTheme} from '../../utils/layout';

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

for (const width of [320, 390, 834, 1440])
  test(`at ${width}px, also at 150% text, every control on Home and Transactions shows its whole outline, at rest and after scrolling`, async ({
    page,
    bankData,
  }) => {
    test.slow();
    await page.setViewportSize({width, height: 700});
    await page.clock.setFixedTime(OCTOBER_NOW);
    for (const bank of lateSavingsHome()) await bankData(bank);
    const walk = async (stops: number) => {
      const {seen, faults} = await hiddenOutlines(page, stops);
      expect(faults).toEqual([]);
      return seen;
    };
    const {rows} = transactionList(page);
    const listed = async (path = '/transactions') => {
      await page.goto(path);
      await expect(rows.first()).toBeVisible();
    };
    const open = {
      home: async () => {
        await page.goto('/');
        await expect(home(page).figure).toBeVisible();
      },
      list: () => listed(),
      search: () => listed('/transactions?search=Example'),
      filters: async () => {
        await listed();
        await filterPanel(page).trigger.click();
        await filterPanel(page).open('Amount');
      },
      note: async () => {
        await listed();
        await transactionRow(page, 'Example Bookshop').open.click();
        await transactionDetails(page).note.click();
        await expect(transactionDetails(page).noteText).toBeVisible();
      },
    };
    for (const [show, least] of [
      [open.home, 12],
      [open.list, 12],
      [open.search, 8],
      [open.filters, 4],
      [open.note, 3],
    ] as const) {
      await show();
      await expectLoaded(page);
      expect(await walk(40)).toBeGreaterThanOrEqual(least);
      await show();
      await expectLoaded(page);
      await atLargeText(page, async () => {
        await walk(40);
      });
    }
  });
