import type {Locator, Page} from '@playwright/test';

import {createAccount} from '../data/account.data';
import {createBankTransaction} from '../data/bank-transaction.data';
import {expect, test} from '../fixtures';
import {mockApi} from '../utils/api-mocks';
import {expectTheme, storeTheme} from '../utils/layout';
import {openTransactionFilter} from '../utils/transaction-filters';

test.use({storageState: {cookies: [], origins: []}, timezoneId: 'Europe/Amsterdam'});

async function signInAs(page: Page, isEmailVerified: boolean) {
  await mockApi(page, '**/health', {status: 'ok'});
  await mockApi(
    page,
    '**/accounts/me',
    createAccount({
      id: '00000000-0000-4000-8000-000000000001',
      name: 'Example Owner',
      email: 'owner@example.com',
      isEmailVerified,
    }),
  );
}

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

      test('the focused From date field shows an outline', async ({page}) => {
        await page.clock.setFixedTime(new Date('2026-10-15T12:00:00Z'));
        await signInAs(page, true);
        await mockApi(page, '**/bank-transactions?**', {
          transactions: [createBankTransaction({bookingDate: '2026-10-05'})],
          total: 1,
        });
        await storeTheme(page, theme);
        await page.goto('/transactions');
        await expectTheme(page, theme);
        const filter = await openTransactionFilter(page, 'Dates');
        // Browsers: show focus on an element reached by keyboard.
        await filter.getByLabel('To', {exact: true}).focus();
        await page.keyboard.press('Shift+Tab');
        const from = filter.getByLabel('From', {exact: true});
        await expect(from).toBeFocused();
        const field = from.locator('xpath=ancestor::*[@data-field][1]');
        await expect(field).toHaveCSS('outline-style', 'solid');
        expect(
          await field.evaluate((element) => {
            const probe = document.createElement('span');
            probe.style.outline = 'var(--focus-width) solid var(--color-action)';
            document.body.append(probe);
            const {outlineWidth, outlineColor} = getComputedStyle(probe);
            probe.remove();
            const drawn = getComputedStyle(element);
            return (
              [drawn.outlineWidth, drawn.outlineColor].join() ===
              [outlineWidth, outlineColor].join()
            );
          }),
        ).toBe(true);
      });

      test('the active slot of the verification code shows an outline', async ({page}) => {
        await signInAs(page, false);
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
