import type {Locator, Page} from '@playwright/test';

import {createAccount} from '../data/account.data';
import {createBankTransaction} from '../data/bank-transaction.data';
import {expect, test} from '../fixtures';
import {fulfillJson} from '../utils/api-mocks';
import {openTransactionFilter} from '../utils/transaction-filters';

test.use({storageState: {cookies: [], origins: []}, timezoneId: 'Europe/Amsterdam'});

function mockApi(page: Page, url: string, body: unknown) {
  return page.route(url, (route) =>
    ['fetch', 'xhr'].includes(route.request().resourceType())
      ? fulfillJson(route, body)
      : route.continue(),
  );
}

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
        await mockApi(page, '**/bank-transactions?**', {
          transactions: [createBankTransaction({bookingDate: '2026-10-05'})],
          total: 1,
        });
        await page.goto('/transactions');
        await expect(page.locator('html')).toContainClass(colorScheme);
        const filter = await openTransactionFilter(page, 'Date');
        // Reached by keyboard, so the browser shows focus.
        await filter.getByRole('combobox', {name: /^Year/}).focus();
        await page.keyboard.press('Shift+Tab');
        const month = filter.getByRole('combobox', {name: /^Month/});
        await expect(month).toBeFocused();
        // Phones get the native select, whose wrapper draws the focus; wider screens get the app's select.
        await expectFocusOutline(width < 768 ? month.locator('..') : month);
      });

      test('the active slot of the verification code shows an outline', async ({page}) => {
        await signInAs(page, false);
        await page.goto('/verify-email');
        await expect(page.locator('html')).toContainClass(colorScheme);
        await page.getByRole('button', {name: 'Enter code manually'}).click();
        const code = page.getByRole('textbox', {name: '6-digit verification code'});
        await code.focus();
        await code.pressSequentially('12');
        const slots = page.locator('[data-input-otp-container] > div:first-child > div');
        await expectFocusOutline(slots.nth(2));
      });
    });
  }
}
