import type {Locator, Page} from '@playwright/test';

import {createAccount} from '../data/account.data';
import {expect, test} from '../fixtures';
import {openTransactionFilter} from '../utils/transaction-filters';

test.use({storageState: {cookies: [], origins: []}, timezoneId: 'Europe/Amsterdam'});

async function signInAs(page: Page, isEmailVerified: boolean) {
  await page.route('**/health', (route) => route.fulfill({status: 200, json: {status: 'ok'}}));
  await page.route('**/accounts/me', (route) =>
    route.fulfill({
      json: createAccount({
        id: '00000000-0000-4000-8000-000000000001',
        name: 'Example Owner',
        email: 'owner@example.com',
        isEmailVerified,
      }),
    }),
  );
}

/** Focus shows as a 2px outline in the theme's focus colour. */
async function expectFocusOutline(mark: Locator) {
  await expect(mark).toHaveCSS('outline-style', 'solid');
  await expect(mark).toHaveCSS('outline-width', '2px');
  // Polled: the slot's colour transition eases the outline in.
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
  for (const colorScheme of ['light', 'dark'] as const) {
    test.describe(`at ${width}px in ${colorScheme}`, () => {
      test.use({viewport: {width, height: 900}, colorScheme});

      test('the focused month select of the date calendar shows an outline', async ({page}) => {
        await page.clock.setFixedTime(new Date('2026-10-15T12:00:00Z'));
        await signInAs(page, true);
        await page.route('**/bank-transactions?**', (route) =>
          route.fulfill({
            json: {
              transactions: [
                {
                  id: '00000000-0000-4000-8000-000000000010',
                  description: 'Example purchase',
                  bookingDate: '2026-10-05',
                  amount: '-10.00',
                  currency: 'EUR',
                  category: 'SHOPPING',
                  categoryStatus: 'COMPLETED',
                  categorySource: 'MANUAL',
                  financialEventType: null,
                  cashFlowTreatment: 'EXPENSE',
                },
              ],
              total: 1,
            },
          }),
        );
        await page.goto('/transactions');
        const filter = await openTransactionFilter(page, 'Date');
        // Reached by keyboard, so the browser shows focus.
        await filter.getByRole('button', {name: 'Go to previous month'}).focus();
        await page.keyboard.press('Tab');
        const month = filter.getByRole('combobox', {name: /^Month/});
        await month.focus();
        // Phones get the native select, whose wrapper draws the focus; wider screens get the app's select.
        await expectFocusOutline(width < 768 ? month.locator('..') : month);
      });

      test('the active slot of the verification code shows an outline', async ({page}) => {
        await signInAs(page, false);
        await page.goto('/verify-email');
        await page.getByRole('button', {name: 'Enter code manually'}).click();
        const code = page.getByRole('textbox', {name: '6-digit verification code'});
        await code.focus();
        await code.pressSequentially('12');
        // The slot after the typed digits is where the next one goes.
        const slots = page.locator('[data-input-otp-container] > div:first-child > div');
        await expectFocusOutline(slots.nth(2));
      });
    });
  }
}
