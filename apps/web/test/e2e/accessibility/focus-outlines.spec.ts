import type {Locator} from '@playwright/test';

import {expect, filterPanel, test} from '../../fixtures';
import {expectTheme, storeTheme} from '../../utils/layout';

test.use({timezoneId: 'Europe/Amsterdam'});

const VIEWPORTS = [
  {width: 1440, ring: (month: Locator) => month},
  // react-day-picker: on a phone its native select lies invisible over the box that shows its focus.
  {
    width: 390,
    ring: (month: Locator) =>
      month
        .page()
        .locator('div', {has: month.page().getByRole('combobox', {name: /^Month/})})
        .last(),
  },
];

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

for (const {width, ring} of VIEWPORTS) {
  for (const theme of ['light', 'dark'] as const) {
    test.describe(`at ${width}px in ${theme}`, () => {
      test.use({viewport: {width, height: 900}});

      test('the focused month select of the date calendar shows an outline', async ({
        page,
        bankData,
      }) => {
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
        const filter = await filterPanel(page).open('Date');
        await filter.getByRole('radio', {name: 'Custom', exact: true}).click();
        // Browsers: show focus on an element reached by keyboard.
        await filter.getByRole('combobox', {name: /^Year/}).focus();
        await page.keyboard.press('Shift+Tab');
        const month = filter.getByRole('combobox', {name: /^Month/});
        await expect(month).toBeFocused();
        await expectFocusOutline(ring(month));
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
