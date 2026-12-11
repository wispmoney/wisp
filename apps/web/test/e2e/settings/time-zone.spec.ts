import type {Locator, Page} from '@playwright/test';

import {expect, test} from '../../fixtures';
import {EmailUtils} from '../../utils/email-utils';
import {animationsSettled} from '../../utils/layout';
import {rowTint} from '../../utils/row-state';
import {settingsDialog} from '../../utils/settings';
import {countAfterToasts} from '../../utils/toasts';

const timeZoneForm = (page: Page) => settingsDialog(page).getByRole('region', {name: 'Time zone'});

const readRows = (current: Locator) =>
  current.evaluate((row) => {
    const next = row.closest('li')!.nextElementSibling!.querySelector('button')!;
    const box = row.getBoundingClientRect();
    return {
      height: box.height,
      gap: next.getBoundingClientRect().top - box.bottom,
    };
  });

test.describe('Account Settings: Time zone', () => {
  test.describe('a new account', () => {
    test.use({timezoneId: 'Europe/Lisbon'});

    test("starts in the browser's time zone", async ({
      signupPage,
      verifyEmailPage,
      homePage,
      accountSettingsPage,
    }) => {
      await EmailUtils.clearEmails();
      await signupPage.navigate();
      const email = await signupPage.fillAndSubmitForm();
      await verifyEmailPage.expectToBeOnPage();
      await verifyEmailPage.inputCodeAndSubmit(await EmailUtils.getVerificationCode(email));
      await homePage.expectToBeOnPage();
      await homePage.expectUserLoggedIn();
      await expect(accountSettingsPage.timeZone).toHaveText('Europe/Lisbon');
    });
  });

  test.describe('changing it', () => {
    // A fresh account per test, so changing the zone never touches the seeded accounts other specs use.
    test.beforeEach(async ({freshAccount, accountSettingsPage, homePage}) => {
      await accountSettingsPage.navigate();
      await expect(homePage.accountEmail).toHaveText(freshAccount.email);
    });

    test('opens inside Settings on the current zone, searches the list, Back leaves the zone as it was, and a chosen zone is saved and kept after reload', async ({
      page,
      accountSettingsPage,
    }) => {
      // An account created without a browser zone has the default one, marked in the list.
      await expect(accountSettingsPage.timeZone).toHaveText('Europe/Amsterdam');
      await accountSettingsPage.editTimeZoneButton.click();
      const form = timeZoneForm(page);
      await expect(settingsDialog(page).getByRole('navigation', {name: 'Breadcrumb'})).toHaveText(
        /^Profile\s*Time zone$/,
      );
      await expect(accountSettingsPage.editTimeZoneButton).toBeHidden();
      const current = form.getByRole('button', {name: 'Europe/Amsterdam'});
      await expect(current).toHaveAttribute('aria-current', 'true');
      await expect(current).toBeFocused();
      await expect(current).toBeInViewport();
      await animationsSettled(settingsDialog(page));
      expect(await readRows(current)).toEqual({height: 36, gap: 2});
      const next = current.locator('xpath=ancestor::li/following-sibling::li[1]/button');
      expect(await rowTint(current)).toBe('selection');
      expect(await rowTint(next)).toBe('none');
      await current.hover();
      await expect.poll(() => rowTint(current)).toBe('selection-hover');
      await next.hover();
      await expect.poll(() => rowTint(next)).toBe('hover');
      expect(await rowTint(current)).toBe('selection');
      await accountSettingsPage.timeZoneSearch.fill('no such place');
      await expect(form.getByText('No time zone called "no such place"')).toBeVisible();

      await accountSettingsPage.timeZoneSearch.fill('new york');
      await settingsDialog(page).getByRole('button', {name: 'Back to Profile'}).click();
      await expect(form).toBeHidden();
      await expect(accountSettingsPage.editTimeZoneButton).toBeFocused();
      await expect(accountSettingsPage.timeZone).toHaveText('Europe/Amsterdam');

      await accountSettingsPage.chooseTimeZone('new york', 'America/New York');
      await expect(form).toBeHidden();
      await expect(accountSettingsPage.timeZone).toHaveText('America/New York');
      await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);

      await page.reload();
      await expect(accountSettingsPage.timeZone).toHaveText('America/New York');
    });

    test.describe('on a phone', () => {
      test.use({viewport: {width: 390, height: 844}, hasTouch: true});

      test('opens on the current zone without focusing the search, and Back returns to Profile', async ({
        page,
        accountSettingsPage,
      }) => {
        await accountSettingsPage.editTimeZoneButton.click();

        const form = timeZoneForm(page);
        const current = form.getByRole('button', {name: 'Europe/Amsterdam'});
        await expect(current).toBeFocused();
        await expect(current).toBeInViewport();
        await expect(accountSettingsPage.timeZoneSearch).not.toBeFocused();
        await animationsSettled(settingsDialog(page));
        expect(await readRows(current)).toMatchObject({height: 44, gap: 2});

        await settingsDialog(page).getByRole('button', {name: 'Back to Profile'}).tap();
        await expect(form).toBeHidden();
        await expect(accountSettingsPage.editTimeZoneButton).toBeFocused();
        await expect(accountSettingsPage.timeZone).toHaveText('Europe/Amsterdam');
      });
    });

    test('reports a failed save once: inside the open form, or as a toast once it has closed', async ({
      page,
      accountSettingsPage,
    }) => {
      let hold: Promise<void> | null = null;
      let release!: () => void;
      await page.route('**/accounts/me', async (route) => {
        if (route.request().method() !== 'PATCH') return route.fallback();
        await hold;
        return route.fulfill({status: 500, json: {message: 'Internal server error'}});
      });

      await accountSettingsPage.chooseTimeZone('helsinki', 'Europe/Helsinki');

      const form = timeZoneForm(page);
      await expect(form.getByRole('alert')).toHaveText("Couldn't save your time zone. Try again.");
      expect(
        await countAfterToasts(page, page.getByText("Couldn't save your time zone. Try again.")),
      ).toBe(1);
      expect(await countAfterToasts(page, page.locator('[data-sonner-toast]'))).toBe(0);
      await expect(form).toBeVisible();
      await expect(accountSettingsPage.timeZone).toHaveText('Europe/Amsterdam');

      hold = new Promise<void>((resolve) => (release = resolve));
      try {
        await form.getByRole('button', {name: 'Europe/Helsinki'}).click();
        await expect(form.getByRole('alert')).toHaveCount(0);
        await settingsDialog(page).getByRole('button', {name: 'Back to Profile'}).click();
        await expect(form).toBeHidden();
        // Opened again, the form waits for the save still running.
        await accountSettingsPage.editTimeZoneButton.click();
        await expect(form.getByRole('button', {name: 'Europe/Helsinki'})).toBeDisabled();
        await settingsDialog(page).getByRole('button', {name: 'Back to Profile'}).click();
        await expect(form).toBeHidden();
      } finally {
        release();
      }
      await expect(page.locator('[data-sonner-toast]')).toHaveText(
        "Couldn't save your time zone. Try again.",
      );
      expect(
        await countAfterToasts(page, page.getByText("Couldn't save your time zone. Try again.")),
      ).toBe(1);
      await expect(accountSettingsPage.timeZone).toHaveText('Europe/Amsterdam');
    });
  });
});
