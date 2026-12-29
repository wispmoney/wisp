import type {Page} from '@playwright/test';

import {
  addDataPage,
  expect,
  home,
  preferencesSettings,
  settingsDialog,
  sidebar,
  signupForm,
  test,
  verifyEmailForm,
} from '../../fixtures';
import {fulfillError, holdRequests} from '../../utils/api-mocks';
import {EmailUtils} from '../../utils/email-utils';
import {animationsSettled, boxOf, layoutShifts} from '../../utils/layout';
import {countAfterToasts, toasts} from '../../utils/toasts';

const timeZoneList = (page: Page) => page.getByRole('dialog', {name: 'Time zone'});

const timeZoneSearch = (page: Page) =>
  timeZoneList(page).getByRole('combobox', {name: 'Search by city or region'});

async function expectIntroUnderTitle(page: Page) {
  const list = timeZoneList(page);
  const [title, intro, search] = await Promise.all(
    [
      list.getByRole('heading', {name: 'Time zone'}),
      list.getByRole('paragraph').filter({hasText: /follow this time zone\.$/}),
      timeZoneSearch(page),
    ].map(boxOf),
  );
  expect(intro.y - title.y - title.height).toBeCloseTo(8, 0);
  expect(search.y - intro.y - intro.height).toBeGreaterThanOrEqual(16);
}

test.describe('Account Settings: Time zone', () => {
  test.describe('a new account', () => {
    test.use({timezoneId: 'Europe/Lisbon'});

    test("starts in the browser's time zone", async ({page}) => {
      await page.goto('/signup');
      const email = await signupForm(page).signUp();
      await expect(page).toHaveURL(/\/verify-email/);
      await expect(verifyEmailForm(page).heading).toBeVisible();
      await verifyEmailForm(page).enterCode(await EmailUtils.getVerificationCode(email));
      await addDataPage(page).setupArrived();
      await addDataPage(page).skip.click();
      await home(page).arrived();
      await sidebar(page).settings.click();
      await expect(page).toHaveURL(/\/settings\/preferences$/);
      await expect(preferencesSettings(page).timeZone).toContainText('Europe/Lisbon');
    });
  });

  test.describe('changing it', () => {
    test.beforeEach(async ({page, freshAccount: _account}) => {
      await page.goto('/settings/preferences');
      await expect(preferencesSettings(page).timeZone).toContainText('Europe/Amsterdam');
    });

    test('opens at its row on the current zone, checked, under what follows the zone', async ({
      page,
    }) => {
      const {timeZone} = preferencesSettings(page);
      await expect(timeZone).toContainText('Europe/Amsterdam');
      await timeZone.click();
      const list = timeZoneList(page);
      await expect(list).toHaveAttribute('data-layer', 'popover');
      const follows = 'Reminders, notifications and the times in emails follow this time zone.';
      await expect(list).toHaveAccessibleDescription(follows);
      await animationsSettled(list);
      await expectIntroUnderTitle(page);
      await expect(list.getByRole('paragraph').filter({hasText: follows})).toBeInViewport({
        ratio: 1,
      });
      await expect(list.getByRole('option', {name: 'Europe/Amsterdam'})).toBeInViewport({ratio: 1});
      await expect(list.getByRole('option', {selected: true})).toHaveText(/^Europe\/Amsterdam/);
    });

    for (const height of [650, 1000])
      test(`in a window ${height}px high its list is up to 560 px high inside the window, and stays in place while someone types`, async ({
        page,
      }) => {
        await page.setViewportSize({width: 1480, height});
        await preferencesSettings(page).timeZone.click();
        const list = timeZoneList(page);
        await animationsSettled(list);
        const opened = await boxOf(list);
        expect(opened.height).toBeGreaterThanOrEqual(555);
        expect(opened.height).toBeLessThanOrEqual(560);
        expect(opened.y).toBeGreaterThanOrEqual(14);
        expect(opened.y + opened.height).toBeLessThanOrEqual(height - 14);
        await timeZoneSearch(page).fill('lisbon');
        await expect(list.getByRole('option')).toHaveCount(1);
        const {x, y} = await boxOf(list);
        expect(layoutShifts({x: opened.x, y: opened.y}, {x, y})).toEqual([]);
        await list.getByRole('button', {name: 'Close'}).click();
        await expect(list).toBeHidden();
        await expect(preferencesSettings(page).timeZone).toBeFocused();
      });

    for (const pointer of ['mouse', 'touch'] as const)
      test.describe(`by ${pointer}`, () => {
        test.use({hasTouch: pointer === 'touch', viewport: {width: 1480, height: 650}});

        test(`a double press on its button opens the list over it and chooses nothing, by ${pointer}`, async ({
          page,
        }) => {
          const {timeZone} = preferencesSettings(page);
          const {x, y, width, height} = await boxOf(timeZone);
          const [atX, atY] = [x + width / 2, y + height / 2];
          const pressTwice = {
            mouse: () => page.mouse.dblclick(atX, atY),
            touch: async () => {
              await page.touchscreen.tap(atX, atY);
              await page.touchscreen.tap(atX, atY);
            },
          };
          await pressTwice[pointer]();
          const list = timeZoneList(page);
          await animationsSettled(list);
          const opened = await boxOf(list);
          expect(opened.y).toBeLessThan(atY);
          expect(opened.x).toBeLessThan(atX);
          await expect(list.getByRole('option', {selected: true})).toHaveText(/^Europe\/Amsterdam/);
          await list.getByRole('option', {name: /^Europe\/Andorra/}).click();
          await expect(list).toBeHidden();
          await expect(timeZone).toContainText('Europe/Andorra');
        });
      });

    test('a search shows its results from the top, one with no match says so, and Escape clears the search, then closes the list with the zone as it was', async ({
      page,
    }) => {
      await preferencesSettings(page).timeZone.click();
      const list = timeZoneList(page);
      await timeZoneSearch(page).fill('america');
      await expect(list.getByRole('option').first()).toBeInViewport();
      await expect(list.getByRole('option').first()).toContainText('America/');
      await timeZoneSearch(page).fill('no such place');
      await expect(list.getByText('No time zone called "no such place"')).toBeVisible();

      await timeZoneSearch(page).fill('new york');
      await page.keyboard.press('Escape');
      await expect(timeZoneSearch(page)).toHaveValue('');
      await expect(list).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(list).toBeHidden();
      await expect(settingsDialog(page).root).toBeVisible();
      await expect(preferencesSettings(page).timeZone).toBeFocused();
      await expect(preferencesSettings(page).timeZone).toContainText('Europe/Amsterdam');
    });

    test('a chosen zone is saved and kept after a reload', async ({page}) => {
      await preferencesSettings(page).chooseTimeZone('new york', 'America/New York');
      await expect(timeZoneList(page)).toBeHidden();
      await expect(preferencesSettings(page).timeZone).toContainText('America/New York');
      expect(await countAfterToasts(page, toasts(page))).toBe(0);

      await page.reload();
      await expect(preferencesSettings(page).timeZone).toContainText('America/New York');
    });

    test("India's zone is found by its current name whichever name the browser lists, saved under that name, then listed once, found by its old name and marked as the current zone", async ({
      page,
    }) => {
      const list = timeZoneList(page);
      const search = timeZoneSearch(page);
      const india = /^Asia\/(Kolkata|Calcutta) /;
      await preferencesSettings(page).timeZone.click();
      await search.fill('Kolkata');
      await expect(list.getByRole('option')).toHaveCount(1);
      await list.getByRole('option', {name: india}).click();
      await expect(list).toBeHidden();
      await expect(preferencesSettings(page).timeZone).toContainText('Asia/Kolkata');
      await preferencesSettings(page).timeZone.click();
      await search.fill('Calcutta');
      const listed = list.getByRole('option', {name: india});
      await expect(listed).toHaveCount(1);
      await expect(listed).toHaveAccessibleName(/^Asia\/Kolkata /);
      await expect(listed).toHaveAttribute('aria-selected', 'true');
    });

    test.describe('on a phone', () => {
      test.use({viewport: {width: 390, height: 844}, hasTouch: true});

      test('opens a sheet on the current zone without focusing the search', async ({page}) => {
        await preferencesSettings(page).timeZone.tap();

        const list = timeZoneList(page);
        const current = list.getByRole('option', {name: 'Europe/Amsterdam'});
        await expect(current).toBeInViewport();
        await expect(timeZoneSearch(page)).not.toBeFocused();
        await animationsSettled(list);
        await expectIntroUnderTitle(page);

        await list.getByRole('button', {name: 'Close'}).tap();
        await expect(list).toBeHidden();
        await expect(settingsDialog(page).root).toBeVisible();
        await expect(preferencesSettings(page).timeZone).toContainText('Europe/Amsterdam');
      });
    });

    test('offline the list says why above the search field, however far down it opens, and saves nothing', async ({
      page,
    }) => {
      await preferencesSettings(page).chooseTimeZone('new york', 'America/New York');
      const list = timeZoneList(page);
      await expect(list).toBeHidden();
      await expect(preferencesSettings(page).timeZone).toContainText('America/New York');
      await page.context().setOffline(true);
      await preferencesSettings(page).timeZone.click();
      const current = list.getByRole('option', {name: 'America/New York'});
      await expect(current).toBeInViewport({ratio: 1});
      const reason = list.getByRole('status').filter({hasText: /^Offline\s· Connect to save$/});
      await expect(reason).toBeInViewport({ratio: 1});
      await expect(current).toBeDisabled();
      await page.keyboard.press('Escape');
      await expect(preferencesSettings(page).timeZone).toContainText('America/New York');
    });

    test('a saving zone reads Saving… in its field without moving the row, keeps its list shut, and a failed save is reported once as a toast', async ({
      page,
    }) => {
      const release = await holdRequests(page, '**/accounts/me', {
        method: 'PATCH',
        then: (route) => fulfillError(route, 500),
      });

      const row = settingsDialog(page).root.locator('[data-setting="time-zone"]');
      const label = row.getByText('Time zone', {exact: true});
      const before = {row: await row.boundingBox(), label: await label.boundingBox()};
      try {
        await preferencesSettings(page).chooseTimeZone('helsinki', 'Europe/Helsinki');
        await expect(timeZoneList(page)).toBeHidden();
        await expect(preferencesSettings(page).timeZone).toContainText('Saving…');
        expect(
          layoutShifts(before, {row: await row.boundingBox(), label: await label.boundingBox()}),
        ).toEqual([]);
        await expect(preferencesSettings(page).timeZone).toHaveAttribute('aria-disabled', 'true');
      } finally {
        release();
      }
      await expect(toasts(page)).toHaveText("Couldn't save your time zone. Try again.");
      expect(
        await countAfterToasts(page, page.getByText("Couldn't save your time zone. Try again.")),
      ).toBe(1);
      await expect(preferencesSettings(page).timeZone).toContainText('Europe/Amsterdam');
    });
  });
});
