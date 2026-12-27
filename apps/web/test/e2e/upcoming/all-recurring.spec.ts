import type {Page} from '@playwright/test';
import type {BankTransactionsResponse} from '@wisp/contracts';

import {fetchedThrough, onDay, payments} from '../../data/recurring-bank-data.data';
import {expect, test} from '../../fixtures';
import {notice} from '../../parts/bulk-editing';
import {fulfillJson, holdRequests, rateLimited, worstCaseReply} from '../../utils/api-mocks';
import {animationsSettled, boxOf, layoutShifts} from '../../utils/layout';
import {reconnect} from '../../utils/requests';
import {countAfterToasts} from '../../utils/toasts';
import {
  allRecurring,
  backToAll,
  calendarDay,
  cancelSwitch,
  closeDetails,
  detail,
  doneThisMonth,
  figureOf,
  hideSwitch,
  openListedSeries,
  openSeries,
  row,
  section,
  showAllRecurring,
  viewTab,
  wheelTo,
} from '../../utils/upcoming';

const STREAMING = 'Example Streaming';
const ENERGY = 'Example Energy';
const GYM = 'Example Gym';
const PHONE = 'Example Phone';
const LISTS = '**/recurring-series?**';
const LAST_ENDED = 'Example Magazine 6';
const STANDS_OUT = 'Stands out this month';

test.use({timezoneId: 'Europe/Amsterdam', serviceWorkers: 'block'});

async function hideThenUndo(page: Page) {
  await hideSwitch(page).click();
  await expect(notice(page).root).toContainText('Hidden from recurring payments.');
  await notice(page).undo.click();
  await expect(hideSwitch(page)).not.toBeChecked();
}

const bills = () =>
  fetchedThrough('2026-10-15', [
    ...payments(STREAMING, 'ENTERTAINMENT', [
      ...onDay(['2026-05', '2026-06', '2026-07', '2026-08'], 3).map((date): [string, string] => [
        date,
        '-12.99',
      ]),
      ['2026-09-03', '-14.99'],
      ['2026-10-03', '-14.99'],
    ]),
    ...payments(PHONE, 'SERVICES', [
      ...onDay(['2026-05', '2026-06', '2026-07', '2026-08'], 8).map((date): [string, string] => [
        date,
        '-10.00',
      ]),
      ['2026-09-08', '-12.50'],
      ['2026-10-08', '-12.50'],
    ]),
    ...payments(
      GYM,
      'HEALTH',
      onDay(['2026-07', '2026-08', '2026-09', '2026-10'], 5).map((date) => [date, '-30.50']),
    ),
    ...payments(
      ENERGY,
      'HOUSING_AND_UTILITIES',
      ['61.00', '95.00', '48.00', '80.00', '77.00', '160.00'].map((amount, index) => [
        `2026-${String(index + 5).padStart(2, '0')}-07`,
        `-${amount}`,
      ]),
    ),
    ...Array.from({length: 6}, (_, index) =>
      payments(
        `Example Magazine ${index + 1}`,
        'ENTERTAINMENT',
        onDay(['2026-01', '2026-02', '2026-03', '2026-04'], 20 - index).map((date) => [
          date,
          `-${index + 5}.00`,
        ]),
      ),
    ).flat(),
  ]);

test.beforeEach(async ({page, bankData}) => {
  await bankData(bills());
  await page.clock.setFixedTime(new Date('2026-10-15T10:00:00Z'));
});

for (const width of [390, 1440])
  test.describe(`at ${width}px`, () => {
    test.use({viewport: {width, height: 600}});

    test('Back from an ended payment, in the panel or the browser, returns to its row among the open ended ones', async ({
      page,
    }) => {
      await page.goto('/upcoming');
      await showAllRecurring(page);
      const all = allRecurring(page);
      await wheelTo(all, all.getByRole('button', {name: '6 ended'}), 150);
      await all.getByRole('button', {name: '6 ended'}).click();
      const ended = row(all, LAST_ENDED).getByRole('button');
      await wheelTo(all, ended, 150);
      await ended.hover();
      const place = await boxOf(ended);
      for (const back of [() => backToAll(page), () => page.goBack()]) {
        await openListedSeries(page, LAST_ENDED);
        await back();
        await expect(ended).toBeFocused();
        await animationsSettled(all);
        expect(layoutShifts(place, await boxOf(ended))).toEqual([]);
      }
    });

    test('a bill hidden here leaves Home and its rows there at once, and Undo there brings it back', async ({
      page,
    }) => {
      await page.goto('/');
      const standsOut = section(page, STANDS_OUT);
      await expect(standsOut).toContainText(STREAMING);
      const paid = section(page, 'Latest transactions')
        .getByRole('link', {name: new RegExp(`^${STREAMING}`)})
        .first();
      await page.reload();
      await expect(paid).toHaveAccessibleName(/, recurring payment/);
      await page.getByRole('link', {name: 'Upcoming', exact: true}).click();
      await showAllRecurring(page);
      await openListedSeries(page, STREAMING);
      const release = await holdRequests(page, '**/bank-transactions/stands-out?**');
      try {
        await hideSwitch(page).click();
        await closeDetails(page);
        await expect(notice(page).root).toContainText('Hidden from recurring payments.');
        await page.getByRole('link', {name: 'Home', exact: true}).click();
        await expect(section(page, 'Latest transactions')).toBeVisible();
        await expect(standsOut.getByText(STREAMING)).toHaveCount(0);
        await expect(paid).not.toHaveAccessibleName(/, recurring payment/);
        await notice(page).undo.click();
        await expect(paid).toHaveAccessibleName(/, recurring payment/);
        await expect(standsOut).toContainText(STREAMING);
        await expect(notice(page).root).toContainText('Counted as recurring again.');
        expect(release.held.length).toBeGreaterThan(0);
      } finally {
        release();
      }
    });
  });

test.describe('with the list beside the page', () => {
  test.use({viewport: {width: 1280, height: 800}});

  for (const {place, open, close} of [
    {
      place: "the page's own list",
      open: (page: Page) => openSeries(page, GYM),
      close: closeDetails,
    },
    {
      place: 'All recurring',
      open: async (page: Page) => {
        await showAllRecurring(page);
        await openListedSeries(page, GYM);
      },
      close: async (page: Page) => {
        await backToAll(page);
        await allRecurring(page).getByRole('button', {name: 'Close', exact: true}).click();
      },
    },
  ])
    test(`a bill opened from ${place} is hidden, and Undo counts it again, in its switch, the calendar and the figures while they can't be read again`, async ({
      page,
    }) => {
      const day = calendarDay(page, '2026-11-05');
      await page.goto('/upcoming');
      await expect(figureOf(page)).toContainText('4 bills in the next 30 days');
      const counted = await figureOf(page).innerText();
      await open(page);
      await rateLimited(page, LISTS);
      await hideSwitch(page).click();
      await expect(notice(page).root).toContainText('Hidden from recurring payments.');
      await expect(hideSwitch(page)).toBeChecked();
      await expect(figureOf(page)).toContainText('3 bills in the next 30 days');
      await expect(day).toBeDisabled();

      await notice(page).undo.click();
      await expect(notice(page).root).toContainText('Counted as recurring again.');
      await expect(hideSwitch(page)).not.toBeChecked();
      await expect(day).toBeEnabled();
      await close(page);
      await expect(row(section(page, 'Thursday 5 November'), GYM)).toBeVisible();
      await expect(figureOf(page)).toHaveText(counted, {useInnerText: true});
    });

  test('a bill counted again by its switch says the figures are updating until they are read', async ({
    page,
  }) => {
    await page.goto('/upcoming');
    await openSeries(page, GYM);
    await hideSwitch(page).click();
    await expect(notice(page).root).toContainText('Hidden from recurring payments.');
    await expect(figureOf(page)).toContainText('3 bills in the next 30 days');
    const release = await holdRequests(page, LISTS);
    try {
      await hideSwitch(page).click();
      await expect(notice(page).root).toContainText('Counted as recurring again.');
      await expect(hideSwitch(page)).not.toBeChecked();
      await expect(hideSwitch(page)).not.toHaveAttribute('aria-disabled');
      await expect(figureOf(page).getByRole('status')).toHaveText('Updating this figure');
    } finally {
      release();
    }
    await expect(figureOf(page)).toContainText('4 bills in the next 30 days');
  });

  test('a refresh that began before a bill was hidden leaves it hidden when its answer comes late', async ({
    page,
  }) => {
    await page.goto('/upcoming');
    await expect(figureOf(page)).toContainText('4 bills in the next 30 days');
    const release = await holdRequests(page, LISTS, {times: 1, serverFirst: true});
    try {
      await reconnect(page);
      await expect.poll(() => release.held.length).toBe(1);
      await rateLimited(page, LISTS);
      await openSeries(page, GYM);
      await hideSwitch(page).click();
      await expect(notice(page).root).toContainText('Hidden from recurring payments.');
    } finally {
      release();
    }
    const [late] = release.held;
    await (await late.response())?.finished();
    expect(await countAfterToasts(page, hideSwitch(page))).toBe(1);
    await expect(hideSwitch(page)).toBeChecked();
    await expect(figureOf(page)).toContainText('3 bills in the next 30 days');
  });

  test('a cancelled bill that goes on after all, then is hidden and brought back with Undo, is on its day', async ({
    page,
  }) => {
    await page.goto('/upcoming');
    await openSeries(page, GYM);
    const day = calendarDay(page, '2026-11-05');
    for (const isCancelled of [true, false]) {
      await cancelSwitch(page).click();
      await expect(cancelSwitch(page)).toBeChecked({checked: isCancelled});
      await expect(cancelSwitch(page)).not.toHaveAttribute('aria-disabled');
    }
    await rateLimited(page, LISTS);
    await hideThenUndo(page);
    await expect(day).toBeEnabled();
    await expect(figureOf(page)).toContainText('4 bills in the next 30 days');
  });

  test('Undo of hiding a cancelled bill brings back what it was paid this month', async ({
    page,
  }) => {
    await page.goto('/upcoming');
    const paid = doneThisMonth(page);
    await expect(paid).toHaveText('Paid in October€217.99');
    await openSeries(page, GYM);
    await cancelSwitch(page).click();
    await expect(cancelSwitch(page)).toBeChecked();
    await expect(cancelSwitch(page)).not.toHaveAttribute('aria-disabled');
    await rateLimited(page, LISTS);
    await hideSwitch(page).click();
    await expect(notice(page).root).toContainText('Hidden from recurring payments.');
    await closeDetails(page);
    await expect(paid).toHaveText('Paid in October€187.49');
    await notice(page).undo.click();
    await expect(paid).toHaveText('Paid in October€217.99');
    await expect(calendarDay(page, '2026-11-05')).toBeDisabled();
  });

  test('a bill the bank brought in since the page opened is hidden and brought back with Undo on its day', async ({
    page,
    bankData,
  }) => {
    await page.goto('/upcoming');
    await expect(figureOf(page)).toContainText('4 bills in the next 30 days');
    await bankData(
      fetchedThrough(
        '2026-10-15',
        payments(
          'Example Climbing',
          'HEALTH',
          onDay(['2026-07', '2026-08', '2026-09', '2026-10'], 9).map((date) => [date, '-24.00']),
        ),
      ),
    );
    await reconnect(page);
    await showAllRecurring(page);
    await openListedSeries(page, 'Example Climbing');
    await rateLimited(page, LISTS);
    await hideThenUndo(page);
    await expect(calendarDay(page, '2026-11-09')).toBeEnabled();
    await expect(figureOf(page)).toContainText('5 bills in the next 30 days');
  });

  test('with two bills hidden, Undo of the first brings only that one back to Home', async ({
    page,
  }) => {
    await page.goto('/');
    const standsOut = section(page, STANDS_OUT);
    await expect(standsOut).toContainText(STREAMING);
    await expect(standsOut).toContainText(PHONE);
    await page.getByRole('link', {name: 'Upcoming', exact: true}).click();
    await showAllRecurring(page);
    const release = await holdRequests(page, '**/bank-transactions/stands-out?**');
    try {
      for (const name of [STREAMING, PHONE]) {
        await openListedSeries(page, name);
        await hideSwitch(page).click();
        await expect(hideSwitch(page)).not.toHaveAttribute('aria-disabled');
        await backToAll(page);
        await expect(row(allRecurring(page), name)).toHaveCount(0);
      }
      await page.getByRole('link', {name: 'Home', exact: true}).click();
      await expect(section(page, 'Latest transactions')).toBeVisible();
      await expect(standsOut.getByText(/^Example (Streaming|Phone)/)).toHaveCount(0);
      const newest = await notice(page).root.elementHandle();
      await notice(page).close.click();
      await newest.waitForElementState('hidden');
      await notice(page).undo.click();
      await expect(standsOut).toContainText(STREAMING);
      await expect(standsOut).not.toContainText(PHONE);
    } finally {
      release();
    }
  });

  test('an address that names a transaction but no recurring payment opens its view', async ({
    page,
  }) => {
    await page.goto('/upcoming?view=all&payment=00000000-0000-4000-8000-000000000001');
    await expect(viewTab(page, 'All')).toHaveAttribute('aria-selected', 'true');
    await openListedSeries(page, GYM);
    await page.goBack();
    await expect(row(allRecurring(page), GYM)).toBeVisible();
    await expect(detail(page)).toBeHidden();
  });

  test('the payment table and its heading count a payment that arrives while it is open', async ({
    page,
  }) => {
    const PAYMENTS = '**/bank-transactions?**';
    await worstCaseReply(page, PAYMENTS, async (route) => {
      const response = await route.fetch();
      const answer = (await response.json()) as BankTransactionsResponse;
      await fulfillJson<BankTransactionsResponse>(route, {
        ...answer,
        transactions: answer.transactions.slice(1),
        total: answer.total - 1,
      });
    });
    await page.goto('/upcoming');
    await openSeries(page, ENERGY);
    await detail(page).getByRole('button', {name: 'Payment by payment'}).click();
    const headed = (count: number) =>
      page.getByRole('heading', {name: `Last ${count} payments`, exact: true});
    await expect(headed(5)).toBeVisible();
    await page.unroute(PAYMENTS);
    await reconnect(page);
    await expect(page.getByRole('table', {name: 'Last 6 payments'})).toBeVisible();
    await expect(headed(6)).toBeVisible();
  });
});
