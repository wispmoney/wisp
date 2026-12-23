import type {Locator, Page} from '@playwright/test';

import {
  expect,
  home,
  profileSettings,
  settingsDialog,
  sidebar,
  signupForm,
  test,
  verifyEmailForm,
} from '../../fixtures';
import {fulfillError, holdRequests} from '../../utils/api-mocks';
import {EmailUtils} from '../../utils/email-utils';
import {animationsSettled, layoutShifts} from '../../utils/layout';
import {rowTint} from '../../utils/row-state';
import {countAfterToasts, toasts} from '../../utils/toasts';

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

    test("starts in the browser's time zone", async ({page}) => {
      await page.goto('/signup');
      const email = await signupForm(page).signUp();
      await expect(page).toHaveURL(/\/verify-email/);
      await expect(verifyEmailForm(page).heading).toBeVisible();
      await verifyEmailForm(page).enterCode(await EmailUtils.getVerificationCode(email));
      await home(page).arrived();
      await sidebar(page).settings.click();
      await expect(page).toHaveURL(/\/settings\/profile$/);
      await expect(profileSettings(page).email).toBeVisible();
      await expect(profileSettings(page).timeZone).toHaveText('Europe/Lisbon');
    });
  });

  test.describe('changing it', () => {
    test.beforeEach(async ({page, freshAccount}) => {
      await page.goto('/settings/profile');
      await expect(profileSettings(page).email).toContainText(freshAccount.email);
    });

    test('opens a list as wide as its field on the current zone, moves focus to the search, and tints the current zone apart from a hovered one', async ({
      page,
    }) => {
      await expect(profileSettings(page).timeZone).toHaveText('Europe/Amsterdam');
      await profileSettings(page).timeZone.click();
      const list = timeZoneList(page);
      await expect(list).toContainText(
        'Reminders, alerts and the times in emails follow this time zone.',
      );
      await expect(list).toBeFocused();
      await animationsSettled(list);
      expect((await list.boundingBox())!.width).toBeCloseTo(
        (await profileSettings(page).timeZone.boundingBox())!.width,
        0,
      );
      await page.keyboard.press('Tab');
      await expect(
        page
          .getByRole('dialog', {name: 'Time zone'})
          .getByRole('searchbox', {name: 'Search time zones'}),
      ).toBeFocused();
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
    });

    test('a search shows its results from the top, one with no match says so, and Escape clears the search, then closes the list with the zone as it was', async ({
      page,
    }) => {
      await profileSettings(page).timeZone.click();
      const list = timeZoneList(page);
      await page
        .getByRole('dialog', {name: 'Time zone'})
        .getByRole('searchbox', {name: 'Search time zones'})
        .fill('america');
      await expect(list.getByRole('listitem').first()).toBeInViewport();
      await expect(list.getByRole('listitem').first()).toContainText('America/');
      await page
        .getByRole('dialog', {name: 'Time zone'})
        .getByRole('searchbox', {name: 'Search time zones'})
        .fill('no such place');
      await expect(list.getByText('No time zone called "no such place"')).toBeVisible();

      await page
        .getByRole('dialog', {name: 'Time zone'})
        .getByRole('searchbox', {name: 'Search time zones'})
        .fill('new york');
      await page.keyboard.press('Escape');
      await expect(
        page
          .getByRole('dialog', {name: 'Time zone'})
          .getByRole('searchbox', {name: 'Search time zones'}),
      ).toHaveValue('');
      await expect(list).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(list).toBeHidden();
      await expect(settingsDialog(page).root).toBeVisible();
      await expect(profileSettings(page).timeZone).toBeFocused();
      await expect(profileSettings(page).timeZone).toHaveText('Europe/Amsterdam');
    });

    test('a chosen zone is saved and kept after a reload', async ({page}) => {
      await profileSettings(page).chooseTimeZone('new york', 'America/New York');
      await expect(timeZoneList(page)).toBeHidden();
      await expect(profileSettings(page).timeZone).toHaveText('America/New York');
      expect(await countAfterToasts(page, toasts(page))).toBe(0);

      await page.reload();
      await expect(profileSettings(page).timeZone).toHaveText('America/New York');
    });

    test("India's zone is found by its current name whichever name the browser lists, saved under that name, then listed once, found by its old name and marked as the current zone", async ({
      page,
    }) => {
      const list = timeZoneList(page);
      const search = list.getByRole('searchbox', {name: 'Search time zones'});
      const india = /^Asia\/(Kolkata|Calcutta) /;
      await profileSettings(page).timeZone.click();
      await search.fill('Kolkata');
      await expect(list.getByRole('list', {name: 'Time zones'}).getByRole('button')).toHaveCount(1);
      await list.getByRole('button', {name: india}).click();
      await expect(list).toBeHidden();
      await expect(profileSettings(page).timeZone).toHaveText('Asia/Kolkata');
      await profileSettings(page).timeZone.click();
      await search.fill('Calcutta');
      const listed = list.getByRole('button', {name: india});
      await expect(listed).toHaveCount(1);
      await expect(listed).toHaveAccessibleName(/^Asia\/Kolkata /);
      await expect(listed).toHaveAttribute('aria-current', 'true');
    });

    test.describe('on a phone', () => {
      test.use({viewport: {width: 390, height: 844}, hasTouch: true});

      test('opens a sheet on the current zone without focusing the search', async ({page}) => {
        await profileSettings(page).timeZone.tap();

        const list = timeZoneList(page);
        const current = list.getByRole('button', {name: 'Europe/Amsterdam'});
        await expect(current).toBeInViewport();
        await expect(
          page
            .getByRole('dialog', {name: 'Time zone'})
            .getByRole('searchbox', {name: 'Search time zones'}),
        ).not.toBeFocused();
        await animationsSettled(list);
        expect(await readRows(current)).toMatchObject({height: 44, gap: 2});

        await list.getByRole('button', {name: 'Close'}).tap();
        await expect(list).toBeHidden();
        await expect(settingsDialog(page).root).toBeVisible();
        await expect(profileSettings(page).timeZone).toHaveText('Europe/Amsterdam');
      });
    });

    test('a saving zone reads Saving… in its field without moving the row, keeps its list shut, and a failed save is reported once as a toast', async ({
      page,
    }) => {
      const release = await holdRequests(page, '**/accounts/me', {
        method: 'PATCH',
        then: (route) => fulfillError(route, 500),
      });

      const row = settingsDialog(page).root.locator('#setting-time-zone');
      const label = row.getByText('Time zone', {exact: true});
      const before = {row: await row.boundingBox(), label: await label.boundingBox()};
      try {
        await profileSettings(page).chooseTimeZone('helsinki', 'Europe/Helsinki');
        await expect(timeZoneList(page)).toBeHidden();
        await expect(profileSettings(page).timeZone).toHaveText('Saving…');
        expect(
          layoutShifts(before, {row: await row.boundingBox(), label: await label.boundingBox()}),
        ).toEqual([]);
        await expect(profileSettings(page).timeZone).toHaveAttribute('aria-disabled', 'true');
      } finally {
        release();
      }
      await expect(toasts(page)).toHaveText("Couldn't save your time zone. Try again.");
      expect(
        await countAfterToasts(page, page.getByText("Couldn't save your time zone. Try again.")),
      ).toBe(1);
      await expect(profileSettings(page).timeZone).toHaveText('Europe/Amsterdam');
    });
  });
});
