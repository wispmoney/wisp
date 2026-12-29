import type {Page} from '@playwright/test';

import {fetchedThrough, onDay, payments} from '../../data/recurring-bank-data.data';
import {expect, test} from '../../fixtures';
import {errorReply, holdRequests, rateLimited} from '../../utils/api-mocks';
import {boxOf, expectLoaded, expectNoHorizontalOverflow, layoutShifts} from '../../utils/layout';
import {slowStepsBack} from '../../utils/slow-history';
import {countAfterToasts, toasts} from '../../utils/toasts';
import {
  allRecurring,
  backToAll,
  closeButton,
  detail,
  hideSwitch,
  openListedSeries,
  openSeries,
  row,
  viewTab,
} from '../../utils/upcoming';

const CHANGES = '**/recurring-series/changes?**';

test.use({timezoneId: 'Europe/Amsterdam', serviceWorkers: 'block'});

const bills = () =>
  fetchedThrough('2026-10-15', [
    ...payments('Example Streaming', 'ENTERTAINMENT', [
      ...onDay(['2026-05', '2026-06', '2026-07', '2026-08'], 3).map((date): [string, string] => [
        date,
        '-12.99',
      ]),
      ['2026-09-03', '-14.99'],
      ['2026-10-03', '-14.99'],
    ]),
    ...payments('Example Phone', 'SERVICES', [
      ...onDay(['2026-05', '2026-06', '2026-07', '2026-08'], 23).map((date): [string, string] => [
        date,
        '-9.00',
      ]),
      ['2026-09-23', '-5.50'],
    ]),
    ...payments(
      'Example Gym',
      'HEALTH',
      onDay(['2026-07', '2026-08', '2026-09', '2026-10'], 1).map((date) => [date, '-30.50']),
    ),
  ]);

const changes = (page: Page) =>
  allRecurring(page).getByRole('list', {name: 'Changes'}).getByRole('listitem');
const month = (page: Page, name: string) =>
  allRecurring(page).getByRole('heading', {name, exact: true});
const step = (page: Page, name: 'Previous month' | 'Next month') =>
  allRecurring(page).getByRole('button', {name});

for (const width of [390, 1280])
  test.describe(`at ${width}px`, () => {
    test.use({viewport: {width, height: 844}});

    test.beforeEach(async ({page, bankData}) => {
      await bankData(bills());
      await page.clock.setFixedTime(new Date('2026-10-15T10:00:00Z'));
    });

    test('Changes shows a month at a time, with old and new prices and new bills, and keeps the month after a payment and a reload', async ({
      page,
    }) => {
      await page.goto('/upcoming?view=all');
      await expect(row(allRecurring(page), 'Example Gym')).toBeVisible();
      await viewTab(page, 'All').focus();
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('Enter');
      await expect(viewTab(page, 'Changes')).toHaveAttribute('aria-selected', 'true');
      await expect(page).toHaveURL(/view=changes/);
      await expect(month(page, 'October 2026')).toBeVisible();
      await expect(allRecurring(page).getByText('No changes in October')).toBeVisible();
      await expect(step(page, 'Next month')).toHaveAttribute('aria-disabled', 'true');

      await step(page, 'Previous month').click();
      await expect(month(page, 'September 2026')).toBeVisible();
      await expect(changes(page)).toHaveText([
        /^Example StreamingWas €12\.99 · since 3 Sep.*€14\.99.*€2\.00 more/,
        /^Example PhoneWas €9\.00 · since 23 Sep.*€5\.50.*€3\.50 less/,
      ]);
      await expectNoHorizontalOverflow(page);

      await openListedSeries(page, 'Example Phone');
      await backToAll(page);
      await expect(month(page, 'September 2026')).toBeVisible();
      await expect(row(allRecurring(page), 'Example Phone').getByRole('button')).toBeFocused();
      await page.reload();
      await expect(changes(page)).toHaveCount(2);

      for (const name of ['August 2026', 'July 2026']) {
        await step(page, 'Previous month').click();
        await expect(month(page, name)).toBeVisible();
      }
      await expect(changes(page)).toHaveText([/^Example GymNew · first paid 1 Jul.*€30\.50/]);
      for (const name of ['June 2026', 'May 2026']) {
        await step(page, 'Previous month').click();
        await expect(month(page, name)).toBeVisible();
      }
      await expect(step(page, 'Previous month')).toHaveAttribute('aria-disabled', 'true');
      await expect(detail(page)).toBeHidden();
    });

    test('a switch that fails to save after its panel was closed says so once in a notice', async ({
      page,
    }) => {
      await page.goto('/upcoming');
      await openSeries(page, 'Example Gym');
      await errorReply(page, '**/recurring-series/*/hidden', {status: 500});
      const release = await holdRequests(page, '**/recurring-series/*/hidden');
      await slowStepsBack(page);
      try {
        await hideSwitch(page).click();
        await expect.poll(() => release.held.length).toBe(1);
        await closeButton(page).click();
      } finally {
        release();
      }
      await expect(toasts(page)).toContainText("Couldn't hide this recurring payment. Try again.");
      await expect(detail(page)).toBeHidden();
      expect(await countAfterToasts(page, toasts(page))).toBe(1);
    });

    test('a bill hidden from Changes leaves its month while the changes fail to load again', async ({
      page,
    }) => {
      await page.goto('/upcoming?view=changes');
      await step(page, 'Previous month').click();
      await expect(changes(page)).toHaveCount(2);
      await openListedSeries(page, 'Example Phone');
      await rateLimited(page, CHANGES);
      await hideSwitch(page).click();
      await expect(page.getByText('Hidden from recurring payments.')).toBeAttached();
      await expect(hideSwitch(page)).toBeChecked();
      await backToAll(page);
      await expect(month(page, 'September 2026')).toBeVisible();
      await expect(changes(page)).toHaveText([/^Example Streaming/]);
    });

    test('while a month loads its tabs and steps stay in place, and a failed month says so and can be tried again', async ({
      page,
    }) => {
      await page.goto('/upcoming?view=changes');
      await expect(allRecurring(page).getByText('No changes in October')).toBeVisible();
      await expectLoaded(page);
      const places = async () => [
        await boxOf(viewTab(page, 'Changes')),
        await boxOf(step(page, 'Previous month')),
      ];
      const before = await places();
      const release = await holdRequests(page, CHANGES);
      try {
        await step(page, 'Previous month').click();
        await expect(
          allRecurring(page).getByRole('status', {name: 'Loading changes'}),
        ).toBeAttached();
        expect(layoutShifts(before, await places())).toEqual([]);
      } finally {
        release();
      }
      await expect(changes(page)).toHaveCount(2);
      expect(layoutShifts(before, await places())).toEqual([]);

      await errorReply(page, CHANGES, {
        status: 404,
        body: {statusCode: 404, message: 'Not found.'},
      });
      await step(page, 'Previous month').click();
      await expect(allRecurring(page).getByText("Couldn't load the changes")).toBeVisible();
      expect(await countAfterToasts(page, page.getByText("Couldn't load the changes"))).toBe(1);
      expect(layoutShifts(before, await places())).toEqual([]);
      await page.unroute(CHANGES);
      await allRecurring(page).getByRole('button', {name: 'Try again'}).click();
      await expect(allRecurring(page).getByText('No changes in August')).toBeVisible();
    });

    test('Changes says so when the recurring payments fail to load, and trying again brings its rows and months', async ({
      page,
    }) => {
      await rateLimited(page, '**/recurring-series?**');
      await page.goto('/upcoming?view=changes&month=2026-09');
      const all = allRecurring(page);
      await expect(all.getByText("Couldn't load recurring payments")).toBeVisible();
      await expect(changes(page)).toHaveCount(0);
      await page.unroute('**/recurring-series?**');
      await all.getByRole('button', {name: 'Try again'}).click();
      await openListedSeries(page, 'Example Phone');
      await backToAll(page);
      await step(page, 'Previous month').click();
      await expect(month(page, 'August 2026')).toBeVisible();
    });
  });
