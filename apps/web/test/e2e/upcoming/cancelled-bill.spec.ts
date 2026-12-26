import type {Page} from '@playwright/test';
import type {
  RecurringSeriesCancelledUpdate,
  RecurringSeriesHiddenUpdate,
  ScopedRecurringSeriesLists,
} from '@wisp/contracts';

import {fetchedThrough, onDay, payments} from '../../data/recurring-bank-data.data';
import {
  mockRecurringPage,
  recurringLists,
  recurringSeries,
  worstCaseRecurring,
} from '../../data/recurring.data';
import {API_URL, APP_ORIGIN_HEADERS, expect, test} from '../../fixtures';
import {fulfillError, holdRequests} from '../../utils/api-mocks';
import {
  animationsSettled,
  atLargeText,
  atUsualText,
  boxOf,
  expectLoaded,
  expectNoHorizontalOverflow,
  layoutShifts,
} from '../../utils/layout';
import {countAfterToasts, toasts} from '../../utils/toasts';
import {
  allRecurring,
  cancelSwitch,
  closeDetails,
  detail,
  doneThisMonth,
  leftThisMonth,
  openListedSeries,
  openSeries,
  properties,
  row,
  section,
  showAllRecurring,
} from '../../utils/upcoming';

const AS_OF = '2026-10-15';
const SIX_MONTHS = ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09'];
const ENERGY = 'Example Energy';
const OFFLINE = 'Offline\u00a0· Connect to change this';
const STREAMING = 'Example Streaming';

test.use({timezoneId: 'Europe/Amsterdam', serviceWorkers: 'block'});

const bills = () =>
  fetchedThrough(AS_OF, [
    ...payments(
      ENERGY,
      'HOUSING_AND_UTILITIES',
      onDay(SIX_MONTHS, 10).map((date) => [date, '-78.50']),
    ),
    ...payments(
      STREAMING,
      'ENTERTAINMENT',
      onDay([...SIX_MONTHS, '2026-10'], 3).map((date) => [date, '-14.99']),
    ),
  ]);

async function cancelOn(page: Page, name: string, cancelledOn: string, {hidden = false} = {}) {
  const lists = await page.request.get(`${API_URL}/recurring-series?asOf=${AS_OF}`, {
    headers: APP_ORIGIN_HEADERS,
  });
  const {expenses} = (await lists.json()) as ScopedRecurringSeriesLists;
  const {key} = expenses.series.find((series) => series.name === name)!;
  const saved = await page.request.patch(`${API_URL}/recurring-series/${key}/cancelled`, {
    data: {cancelledOn} satisfies RecurringSeriesCancelledUpdate,
    headers: APP_ORIGIN_HEADERS,
  });
  expect(saved.status()).toBe(204);
  const shown = await page.request.patch(`${API_URL}/recurring-series/${key}/hidden`, {
    data: {hidden} satisfies RecurringSeriesHiddenUpdate,
    headers: APP_ORIGIN_HEADERS,
  });
  expect(shown.status()).toBe(204);
}

for (const width of [390, 1280]) {
  test.describe(`at ${width}px`, () => {
    test.use({viewport: {width, height: 844}});

    test.beforeEach(async ({page, bankData}) => {
      await bankData(bills());
      await page.clock.setFixedTime(new Date(`${AS_OF}T10:00:00Z`));
    });

    test('a late bill the person cancelled leaves Upcoming and what is left to pay, and is expected again after Undo or from its details', async ({
      page,
    }) => {
      await page.goto('/upcoming');
      const late = section(page, 'Late');
      await expect(leftThisMonth(page)).toHaveText('Left to pay in October€78.50');
      const say = late.getByRole('button', {name: 'I cancelled this'});
      const release = await holdRequests(page, '**/recurring-series/*/cancelled', {
        then: (route) => fulfillError(route, 500),
      });
      try {
        await say.click();
        await expect(late.getByRole('button', {name: 'Saving…'})).toHaveAttribute(
          'aria-busy',
          'true',
        );
      } finally {
        release();
      }
      const failed = page.getByText("Couldn't mark this as cancelled. Try again.");
      await expect(toasts(page).filter({has: failed})).toBeVisible();
      expect(await countAfterToasts(page, failed.filter({visible: true}))).toBe(1);
      const tryAgain = late.getByRole('button', {name: 'Try again'});
      await expect(tryAgain).toBeFocused();
      await toasts(page).getByRole('button', {name: 'Close'}).click();
      await page.unroute('**/recurring-series/*/cancelled');

      await tryAgain.click();
      await expect(late).toBeHidden();
      await expect(row(page, ENERGY)).toHaveCount(0);
      await expect(leftThisMonth(page)).toHaveText('Left to pay in October€0.00');
      await expect(doneThisMonth(page)).toHaveText('Paid in October€14.99');
      await expect(row(page, STREAMING).first().getByRole('button').first()).toBeFocused();
      await expect(toasts(page)).toContainText(`${ENERGY} is marked as cancelled.`);
      await toasts(page).getByRole('button', {name: 'Undo'}).click();
      await expect(row(late, ENERGY)).toBeVisible();
      await expect(leftThisMonth(page)).toHaveText('Left to pay in October€78.50');

      await openSeries(page, ENERGY);
      await cancelSwitch(page).click();
      await expect(detail(page)).toContainText(
        'Monthly · Housing and utilities · Cancelled 15 Oct',
      );
      await expect(cancelSwitch(page)).toBeChecked();
      await expect(properties(page).first()).toHaveText('Latest paymentThu 10 Sep');
      await closeDetails(page);

      await showAllRecurring(page);
      await page.getByRole('button', {name: '1 ended'}).click();
      await expect(row(allRecurring(page), ENERGY)).toContainText(
        'Monthly · you cancelled this on 15 Oct',
      );
      await openListedSeries(page, ENERGY);
      await cancelSwitch(page).click();
      await expect(cancelSwitch(page)).not.toBeChecked();
      await expect(properties(page).first()).toHaveText('ExpectedSat 10 Oct · 5 days late');
    });

    test('a payment after the person cancelled a bill is told on Upcoming with that payment until they say it was the last one', async ({
      page,
    }) => {
      await cancelOn(page, STREAMING, '2026-10-01');
      await page.goto('/upcoming');
      const taken = section(page, 'Paid after you cancelled');
      await expect(row(taken, STREAMING)).toContainText('Paid 3 Oct');
      await expect(row(taken, STREAMING)).toContainText('€14.99');
      await expectNoHorizontalOverflow(page);
      await expectLoaded(page);
      const asked = await boxOf(row(taken, STREAMING));
      await page.context().setOffline(true);
      await expect(taken.getByText(OFFLINE)).toBeVisible();
      await expect(taken.getByRole('button', {name: 'It was the last one'})).toBeHidden();
      expect(layoutShifts(asked, await boxOf(row(taken, STREAMING)))).toEqual([]);
      await page.context().setOffline(false);
      await taken.getByRole('button', {name: 'It was the last one'}).click();
      await expect(taken).toBeHidden();
      await toasts(page).getByRole('button', {name: 'Undo'}).click();
      await expect(taken).toBeVisible();
      await expect(row(taken, STREAMING)).toContainText('Paid 3 Oct');
    });

    test('the details of a cancelled bill paid after that ask about it, say when an answer was not saved, and take it on Try again', async ({
      page,
    }) => {
      await cancelOn(page, STREAMING, '2026-10-01');
      await page.goto('/upcoming');
      const taken = section(page, 'Paid after you cancelled');
      await row(taken, STREAMING).getByRole('button').first().click();
      const warning = detail(page).locator('[data-paid-since]');
      await expect(warning).toContainText(
        'You cancelled this on 1 Oct. Since then you paid €14.99 on 3 Oct.',
      );
      const lastOne = warning.getByRole('button', {name: 'It was the last one'});
      await expectLoaded(detail(page));
      await animationsSettled(detail(page));
      const before = await boxOf(warning);
      const release = await holdRequests(page, '**/recurring-series/*/cancelled', {
        then: (route) => fulfillError(route, 500),
      });
      try {
        await lastOne.click();
        await expect(warning.getByRole('button', {name: 'Saving…'})).toBeVisible();
        await expect(cancelSwitch(page)).toBeChecked();
        await expect(cancelSwitch(page)).toBeDisabled();
      } finally {
        release();
      }
      const failed = page.getByText("Couldn't mark this as cancelled. Try again.");
      await expect(warning.getByRole('status')).toContainText('Try again.');
      const tryAgain = warning.getByRole('button', {name: 'Try again'});
      await expect(tryAgain).toBeFocused();
      await expect(cancelSwitch(page)).toHaveAccessibleDescription(/^It has ended/);
      expect(await countAfterToasts(page, failed.filter({visible: true}))).toBe(1);
      expect(layoutShifts(before, await boxOf(warning))).toEqual([]);
      await page.unroute('**/recurring-series/*/cancelled');
      await tryAgain.click();
      await expect(warning).toBeHidden();
      await expect(detail(page)).toContainText('Cancelled 1 Oct');
      await expect(cancelSwitch(page)).toBeChecked();

      await cancelSwitch(page).click();
      await expect(cancelSwitch(page)).not.toBeChecked();
      await expect(properties(page).first()).toHaveText('Next paymentTue 3 Nov · in 19 days');
      await closeDetails(page);
      await expect(row(section(page, 'Tuesday 3 November'), STREAMING)).toBeVisible();
    });

    test('a hidden bill the person cancelled is told too when it was paid after that, and goes on when they say so', async ({
      page,
    }) => {
      await cancelOn(page, STREAMING, '2026-10-01', {hidden: true});
      await page.goto('/upcoming');
      const taken = section(page, 'Paid after you cancelled');
      await expect(row(taken, STREAMING)).toContainText('Paid 3 Oct');
      await page.getByRole('tab', {name: 'Income'}).click();
      const bills = page.getByRole('tab', {name: 'Bills'});
      await expect(bills).toHaveAccessibleName(/1 paid after you cancelled/);
      await bills.click();
      await taken.getByRole('button', {name: 'It goes on after all'}).click();
      await expect(taken).toBeHidden();
      await expect(toasts(page)).toContainText(`${STREAMING} is no longer marked as cancelled.`);
    });
  });
}

const takenOn = (days: string[], answered: string[] = []) => {
  const [paidSince, seen] = [days, answered].map((dates) =>
    dates.map((date) => ({
      id: `00000000-0000-4000-8000-0000${date.split('-').join('')}`,
      date,
      amount: '14.99',
    })),
  );
  return recurringLists([
    recurringSeries({
      key: 'a'.repeat(32),
      name: STREAMING,
      status: 'ENDED',
      lastDate: '2026-10-10',
      cancellation: {on: '2026-10-01', paidSince, answered: seen.map(({id}) => id)},
    }),
  ]);
};

test.describe('when an answer about a cancelled bill is not saved', () => {
  test.use({viewport: {width: 1280, height: 844}, storageState: {cookies: [], origins: []}});

  test.beforeEach(({page}) => page.clock.setFixedTime(new Date(`${AS_OF}T10:00:00Z`)));

  for (const {place, open} of [
    {place: 'on Upcoming', open: (page: Page) => section(page, 'Paid after you cancelled')},
    {
      place: 'in its details',
      open: async (page: Page) => {
        await row(page, STREAMING).getByRole('button').first().click();
        return detail(page).locator('[data-paid-since]');
      },
    },
  ])
    test(`${place}, Try again repeats the answer that was not saved, and a payment that came meanwhile is told`, async ({
      page,
    }) => {
      const cancelling = '**/recurring-series/*/cancelled';
      await mockRecurringPage(page, takenOn(['2026-10-03']));
      await page.goto('/upcoming');
      const warning = await open(page);
      const refuse = await holdRequests(page, cancelling, {
        then: (route) => fulfillError(route, 500),
      });
      try {
        await warning.getByRole('button', {name: 'It was the last one'}).click();
        await mockRecurringPage(page, takenOn(['2026-10-03', '2026-10-10']));
      } finally {
        refuse();
      }
      const failed = page
        .getByText("Couldn't mark this as cancelled. Try again.")
        .filter({visible: true});
      await expect(failed).toBeVisible();
      expect(await countAfterToasts(page, failed)).toBe(1);
      await expect(warning).toContainText('10 Oct');

      const save = await holdRequests(page, cancelling, {
        then: (route) => route.fulfill({status: 204}),
      });
      try {
        await warning.getByRole('button', {name: 'Try again'}).click();
        await mockRecurringPage(page, takenOn(['2026-10-10'], ['2026-10-03']));
      } finally {
        save();
      }

      await expect(warning).not.toContainText(/2 payments|3 Oct/);
      await expect(warning).toContainText('10 Oct');
      await expect(warning.getByRole('button', {name: 'It was the last one'})).toBeVisible();
      expect(save.held.map((request) => request.postDataJSON() as unknown)).toEqual([
        {cancelledOn: '2026-10-01', answered: ['00000000-0000-4000-8000-000020261003']},
      ]);
    });

  for (const width of [320, 1000]) {
    test(`at ${width}px with large text, a late row keeps its size when the connection goes`, async ({
      page,
    }) => {
      await page.setViewportSize({width, height: 844});
      const late = recurringSeries({
        key: 'b'.repeat(32),
        name: ENERGY,
        nextExpectedDate: '2026-10-10',
        flags: ['LATE'],
        thisMonth: {paid: [], due: [{date: '2026-10-10', amount: '30.00', late: true}]},
      });
      await mockRecurringPage(page, recurringLists([late]));
      await page.goto('/upcoming');
      const asked = row(section(page, 'Late'), ENERGY);
      await atLargeText(page, async () => {
        await expect(asked).toContainText('Expected 10 Oct');
        await expectLoaded(page);
        const {height} = await boxOf(asked);
        await page.context().setOffline(true);
        await expect(asked.getByText(OFFLINE)).toBeVisible();
        expect(layoutShifts(height, (await boxOf(asked)).height)).toEqual([]);
      });
    });
  }

  for (const {kind, first, ...said} of [
    {
      kind: 'a late bill',
      first: 'Expected',
      flags: ['LATE' as const],
      nextExpectedDate: '2026-10-10',
    },
    {kind: 'a bill waiting for its bank', first: 'No data yet from', flags: []},
    {
      kind: 'a bill with a higher latest payment',
      first: 'No data yet from',
      flags: ['HIGHER_THAN_USUAL' as const],
      latestAmount: '2345.60',
    },
    {kind: 'a usual bill', first: 'Next payment', flags: [], nextExpectedDate: '2026-11-03'},
  ])
    for (const width of [320, 390, 1440])
      test(`at ${width}px, cancelling ${kind} and taking it back moves no switch`, async ({
        page,
      }) => {
        await page.setViewportSize({width, height: 844});
        const bill = {
          ...worstCaseRecurring().expenses.series.find(({name}) =>
            name.startsWith('ExampleWasser'),
          )!,
          category: 'HOUSING_AND_UTILITIES' as const,
          priceHistory: [
            {amount: '1000.00', from: '2025-09-13', to: '2026-03-13', count: 7},
            {amount: '1234.56', from: '2026-04-13', to: '2026-09-13', count: 6},
          ],
          thisMonth: null,
          ...said,
        };
        const cancelled = {
          ...bill,
          status: 'ENDED' as const,
          flags: [],
          cancellation: {on: AS_OF, paidSince: [], answered: []},
        };
        const save = await holdRequests(page, '**/recurring-series/*/cancelled', {
          then: (route) => route.fulfill({status: 204}),
        });
        save();
        await mockRecurringPage(page, recurringLists([bill]));
        await page.goto('/upcoming');
        await showAllRecurring(page);
        await openListedSeries(page, bill.name);
        const facts = properties(page);
        const place = async () =>
          (await boxOf(cancelSwitch(page))).y -
          (await boxOf(detail(page).getByText(bill.name).first())).y;
        for (const text of [atUsualText, atLargeText])
          await text(page, async () => {
            await expect(facts.first()).toContainText(first);
            await expectLoaded(detail(page));
            await animationsSettled(detail(page));
            const before = await place();

            await mockRecurringPage(page, recurringLists([cancelled]));
            await cancelSwitch(page).click();
            await expect(facts.first()).toContainText('Latest payment');
            await expect(facts.filter({hasText: 'higher than usual'})).toHaveCount(0);
            expect(layoutShifts(before, await place())).toEqual([]);

            await mockRecurringPage(page, recurringLists([bill]));
            await cancelSwitch(page).click();
            await expect(facts.first()).toContainText(first);
            expect(layoutShifts(before, await place())).toEqual([]);
          });
      });
});
