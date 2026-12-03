import type {Locator} from '@playwright/test';

import {expect, test} from '../../fixtures';
import {EmailUtils} from '../../utils/email-utils';
import {animationsSettled} from '../../utils/layout';
import {countAfterToasts} from '../../utils/toasts';

const readRows = (current: Locator) =>
  current.evaluate((row) => {
    const next = row.closest('li')!.nextElementSibling!.querySelector('button')!;
    const box = row.getBoundingClientRect();
    return {
      height: box.height,
      gap: next.getBoundingClientRect().top - box.bottom,
      current: getComputedStyle(row).backgroundImage,
      corners: `${getComputedStyle(row).borderTopLeftRadius} ${getComputedStyle(row).borderBottomLeftRadius}`,
      next: getComputedStyle(next).backgroundImage,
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

      await homePage.settingsLink.click();
      await expect(accountSettingsPage.timeZone).toHaveText('Europe/Lisbon');
    });
  });

  test.describe('changing it', () => {
    // A fresh account per test, so changing the zone never touches the seeded accounts other specs use.
    test.beforeEach(async ({freshAccount, accountSettingsPage, homePage}) => {
      await accountSettingsPage.navigate();
      await expect(homePage.accountEmail).toHaveText(freshAccount.email);
    });

    test('searches the list, saves the chosen zone and keeps it after reload', async ({
      page,
      accountSettingsPage,
    }) => {
      // An account created without a browser zone has the default one, marked in the list.
      await expect(accountSettingsPage.timeZone).toHaveText('Europe/Amsterdam');
      await accountSettingsPage.editTimeZoneButton.click();
      const dialog = page.getByRole('dialog');
      const current = dialog.getByRole('button', {name: 'Europe/Amsterdam'});
      await expect(current).toHaveAttribute('aria-current', 'true');
      await expect(current).toBeFocused();
      await expect(current).toBeInViewport();
      await animationsSettled(dialog);
      const idle = await readRows(current);
      expect(idle).toMatchObject({height: 36, gap: 2, next: 'none', corners: '0px 0px'});
      expect(idle.current).not.toBe('none');
      await current.hover();
      const onCurrent = await readRows(current);
      expect(onCurrent.current).not.toBe(idle.current);
      await current.locator('xpath=ancestor::li/following-sibling::li[1]/button').hover();
      const onNext = await readRows(current);
      expect(onNext.current).toBe(idle.current);
      expect(onNext.next).not.toBe('none');
      expect(onNext.next).not.toBe(idle.current);
      await accountSettingsPage.timeZoneSearch.fill('no such place');
      await expect(dialog.getByText('No time zone called "no such place"')).toBeVisible();

      await accountSettingsPage.timeZoneSearch.fill('new york');
      await dialog.getByRole('button', {name: 'America/New York'}).click();

      await expect(dialog).toBeHidden();
      await expect(accountSettingsPage.timeZone).toHaveText('America/New York');
      await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);

      await page.reload();
      await expect(accountSettingsPage.timeZone).toHaveText('America/New York');
    });

    test.describe('on a phone', () => {
      test.use({viewport: {width: 390, height: 844}, hasTouch: true});

      test('opens the sheet on the current zone without focusing the search, and its × closes it', async ({
        page,
        accountSettingsPage,
      }) => {
        await accountSettingsPage.editTimeZoneButton.click();

        const sheet = page.getByRole('dialog');
        const current = sheet.getByRole('button', {name: 'Europe/Amsterdam'});
        await expect(current).toBeFocused();
        await expect(current).toBeInViewport();
        await expect(accountSettingsPage.timeZoneSearch).not.toBeFocused();
        await animationsSettled(sheet);
        expect(await readRows(current)).toMatchObject({height: 44, gap: 2});

        await sheet.getByRole('button', {name: 'Close', exact: true}).tap();
        await expect(sheet).toBeHidden();
        await expect(accountSettingsPage.editTimeZoneButton).toBeFocused();
        await expect(accountSettingsPage.timeZone).toHaveText('Europe/Amsterdam');
      });
    });

    test('reports a failed save once: inside the open list, or as a toast once it has closed', async ({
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

      const dialog = page.getByRole('dialog');
      await expect(dialog.getByRole('alert')).toHaveText(
        "Couldn't save your time zone. Try again.",
      );
      expect(
        await countAfterToasts(page, page.getByText("Couldn't save your time zone. Try again.")),
      ).toBe(1);
      expect(await countAfterToasts(page, page.locator('[data-sonner-toast]'))).toBe(0);
      await expect(dialog).toBeVisible();
      await expect(accountSettingsPage.timeZone).toHaveText('Europe/Amsterdam');

      hold = new Promise<void>((resolve) => (release = resolve));
      try {
        await dialog.getByRole('button', {name: 'Europe/Helsinki'}).click();
        await expect(dialog.getByRole('alert')).toHaveCount(0);
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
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
