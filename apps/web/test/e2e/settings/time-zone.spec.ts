import type {Locator, Page} from '@playwright/test';

import {expect, test} from '../../fixtures';
import {EmailUtils} from '../../utils/email-utils';
import {animationsSettled, layoutShifts} from '../../utils/layout';
import {rowTint} from '../../utils/row-state';
import {settingsDialog} from '../../utils/settings';
import {countAfterToasts} from '../../utils/toasts';

const timeZoneList = (page: Page) => page.getByRole('dialog', {name: 'Time zone'});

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
    test.beforeEach(async ({freshAccount, accountSettingsPage, homePage}) => {
      await accountSettingsPage.navigate();
      await expect(homePage.accountEmail).toHaveText(freshAccount.email);
    });

    test('opens a list on the current zone, searches it, Escape clears the search and then leaves the zone as it was, and a chosen zone is saved and kept after reload', async ({
      page,
      accountSettingsPage,
    }) => {
      await expect(accountSettingsPage.timeZone).toHaveText('Europe/Amsterdam');
      await accountSettingsPage.editTimeZoneButton.click();
      const list = timeZoneList(page);
      await expect(list).toContainText(
        'Reminders, alerts and the times in emails follow this time zone.',
      );
      await expect(list).toBeFocused();
      await animationsSettled(list);
      expect((await list.boundingBox())!.width).toBeCloseTo(
        (await accountSettingsPage.editTimeZoneButton.boundingBox())!.width,
        0,
      );
      await page.keyboard.press('Tab');
      await expect(accountSettingsPage.timeZoneSearch).toBeFocused();
      const current = list.getByRole('button', {name: 'Europe/Amsterdam'});
      await expect(current).toHaveAttribute('aria-current', 'true');
      await expect(current).toBeInViewport();
      await animationsSettled(list);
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
      await expect(list.getByText('No time zone called "no such place"')).toBeVisible();

      await accountSettingsPage.timeZoneSearch.fill('new york');
      await page.keyboard.press('Escape');
      await expect(accountSettingsPage.timeZoneSearch).toHaveValue('');
      await expect(list).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(list).toBeHidden();
      await expect(settingsDialog(page)).toBeVisible();
      await expect(accountSettingsPage.editTimeZoneButton).toBeFocused();
      await expect(accountSettingsPage.timeZone).toHaveText('Europe/Amsterdam');

      await accountSettingsPage.chooseTimeZone('new york', 'America/New York');
      await expect(list).toBeHidden();
      await expect(accountSettingsPage.timeZone).toHaveText('America/New York');
      expect(await countAfterToasts(page, page.locator('[data-sonner-toast]'))).toBe(0);

      await page.reload();
      await expect(accountSettingsPage.timeZone).toHaveText('America/New York');
    });

    test("India's zone is found by its current name whichever name the browser lists, saved under that name, then listed once, found by its old name and marked as the current zone", async ({
      page,
      accountSettingsPage,
    }) => {
      const list = timeZoneList(page);
      const india = /^Asia\/(Kolkata|Calcutta) /;
      await accountSettingsPage.editTimeZoneButton.click();
      await accountSettingsPage.timeZoneSearch.fill('Kolkata');
      await expect(list.getByRole('list', {name: 'Time zones'}).getByRole('button')).toHaveCount(1);
      await list.getByRole('button', {name: india}).click();
      await expect(list).toBeHidden();
      await expect(accountSettingsPage.timeZone).toHaveText('Asia/Kolkata');
      await accountSettingsPage.editTimeZoneButton.click();
      await accountSettingsPage.timeZoneSearch.fill('Calcutta');
      const listed = list.getByRole('button', {name: india});
      await expect(listed).toHaveCount(1);
      await expect(listed).toHaveAccessibleName(/^Asia\/Kolkata /);
      await expect(listed).toHaveAttribute('aria-current', 'true');
    });

    test.describe('on a phone', () => {
      test.use({viewport: {width: 390, height: 844}, hasTouch: true});

      test('opens a sheet on the current zone without focusing the search', async ({
        page,
        accountSettingsPage,
      }) => {
        await accountSettingsPage.editTimeZoneButton.tap();

        const list = timeZoneList(page);
        const current = list.getByRole('button', {name: 'Europe/Amsterdam'});
        await expect(current).toBeInViewport();
        await expect(accountSettingsPage.timeZoneSearch).not.toBeFocused();
        await animationsSettled(list);
        expect(await readRows(current)).toMatchObject({height: 44, gap: 2});

        await list.getByRole('button', {name: 'Close'}).tap();
        await expect(list).toBeHidden();
        await expect(settingsDialog(page)).toBeVisible();
        await expect(accountSettingsPage.timeZone).toHaveText('Europe/Amsterdam');
      });
    });

    test('a saving zone reads Saving… in its field without moving the row, keeps its list shut, and a failed save is reported once as a toast', async ({
      page,
      accountSettingsPage,
    }) => {
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      await page.route('**/accounts/me', async (route) => {
        if (route.request().method() !== 'PATCH') return route.fallback();
        await held;
        return route.fulfill({status: 500, json: {message: 'Internal server error'}});
      });

      const row = settingsDialog(page).locator('#setting-time-zone');
      const label = row.getByText('Time zone', {exact: true});
      const before = {row: await row.boundingBox(), label: await label.boundingBox()};
      try {
        await accountSettingsPage.chooseTimeZone('helsinki', 'Europe/Helsinki');
        await expect(timeZoneList(page)).toBeHidden();
        await expect(accountSettingsPage.editTimeZoneButton).toHaveText('Saving…');
        expect(
          layoutShifts(before, {row: await row.boundingBox(), label: await label.boundingBox()}),
        ).toEqual([]);
        await expect(accountSettingsPage.editTimeZoneButton).toHaveAttribute(
          'aria-disabled',
          'true',
        );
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
