import type {Locator} from '@playwright/test';

import {expect, filterPanel, test} from '../../fixtures';
import {expectTheme, storeTheme} from '../../utils/layout';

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
