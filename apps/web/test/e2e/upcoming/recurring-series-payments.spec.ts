import type {Page} from '@playwright/test';
import type {
  TestBankDataRequest,
  TestBankDataResponse,
  TestBankTransactionInput,
} from '@wisp/contracts';

import {formatBankTransactionCompactDate} from '../../../src/features/banking/utils/formatters';
import {fetchedThrough, onDay, payments} from '../../data/recurring-bank-data.data';
import {expect, test, transactionDetails, transactionList} from '../../fixtures';
import {errorReply, failLaterPages, holdRequests, rateLimited} from '../../utils/api-mocks';
import {
  allOf,
  animationsSettled,
  atLargeText,
  boxOf,
  expectLoaded,
  layoutShifts,
  scrollUnderFinger,
} from '../../utils/layout';
import {recordQueries} from '../../utils/requests';
import {camt053, importStatements, statementFile} from '../../utils/statement-files';
import {countAfterToasts, toasts} from '../../utils/toasts';
import {filterChip} from '../../utils/transaction-filters';
import {
  allRecurring,
  closeDetails,
  costOf,
  detail,
  hideSwitch,
  monthLabels,
  openListedSeries,
  openSeries,
  paymentChart,
  properties,
  row,
  showAllRecurring,
  wheelDetailsTo,
} from '../../utils/upcoming';

const AS_OF = '2026-10-15';

test.use({timezoneId: 'Europe/Amsterdam', serviceWorkers: 'block'});

const monthsFrom = (year: number, month: number, day: number, count: number) =>
  Array.from({length: count}, (_, index) =>
    new Date(Date.UTC(year, month - 1 + index, day)).toISOString().slice(0, 10),
  );
const alternating = (dates: string[], amounts: string[]): Array<[string, string]> =>
  dates.map((date, index) => [date, amounts[index % amounts.length]]);

const otherActivity = [
  ...payments(
    'Example Streaming',
    'ENTERTAINMENT',
    onDay(['2026-07', '2026-08', '2026-09', '2026-10'], 3).map((date) => [date, '-14.99']),
  ),
  ...payments('Example Shop', 'SHOPPING', [['2026-10-09', '-23.40']]),
];

async function addSeries(
  bankData: (data: TestBankDataRequest) => Promise<TestBankDataResponse>,
  rows: TestBankTransactionInput[],
) {
  const created = await bankData(fetchedThrough(AS_OF, [...rows, ...otherActivity]));
  return created.bankAccounts[0].transactionIds.slice(0, rows.length);
}

const listedPayments = (page: Page, name: string) =>
  detail(page)
    .getByRole('list', {name: `Payments to ${name}`})
    .getByRole('listitem');
const listedIds = (page: Page, name: string) =>
  listedPayments(page, name).evaluateAll((rows) =>
    rows.map((row) => (row as HTMLElement).dataset.transactionId),
  );

async function expectMonthLabelsFit(page: Page) {
  await expectLoaded(paymentChart(page));
  await animationsSettled(detail(page));
  const chart = await boxOf(paymentChart(page));
  const bars = await Promise.all(
    (await allOf(paymentChart(page).locator('[data-bar]'))).map(boxOf),
  );
  const labels = await Promise.all((await allOf(monthLabels(page))).map(boxOf));
  const middle = ({x, width}: {x: number; width: number}) => x + width / 2;
  for (const [at, box] of labels.entries()) {
    if (at > 0) expect(box.x).toBeGreaterThan(labels[at - 1].x + labels[at - 1].width);
    const nearest = Math.min(...bars.map((bar) => Math.abs(middle(bar) - middle(box))));
    const isAtEdge = box.x <= chart.x + 1 || box.x + box.width >= chart.x + chart.width - 1;
    if (!isAtEdge) expect(nearest).toBeLessThan(2);
  }
  expect(labels[0].x).toBeGreaterThanOrEqual(chart.x - 1);
  expect(labels[labels.length - 1].x + labels[labels.length - 1].width).toBeLessThanOrEqual(
    chart.x + chart.width + 1,
  );
}

const histories = [
  {
    kind: 'a month-end bill paid on the 1st',
    name: 'Example Cloud',
    rows: payments(
      'Example Cloud',
      'SERVICES',
      alternating(
        ['2026-04-30', '2026-06-01', '2026-06-30', '2026-07-31', '2026-08-31', '2026-09-30'],
        ['-20.00', '-28.00'],
      ),
    ),
    year: '€288',
    months: ['Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep'],
  },
  {
    kind: 'a bill paid a few days late into the next month',
    name: 'Example Parking',
    rows: payments('Example Parking', 'TRANSPORTATION', [
      ['2026-06-28', '-4.50'],
      ['2026-07-28', '-8.00'],
      ['2026-08-28', '-5.50'],
      ['2026-10-02', '-9.00'],
    ]),
    year: '€81',
    months: ['Jun', 'Jul', 'Aug', 'Sep'],
  },
  {
    kind: 'a four-weekly bill',
    name: 'Example Gym',
    rows: payments(
      'Example Gym',
      'HEALTH',
      alternating(
        [
          '2026-04-17',
          '2026-05-15',
          '2026-06-12',
          '2026-07-10',
          '2026-08-07',
          '2026-09-04',
          '2026-10-02',
        ],
        ['-20.00', '-28.00'],
      ),
    ),
    year: '€312',
    months: ['Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct'],
  },
  {
    kind: 'a bill with months missing over more than a year',
    name: 'Example Video',
    rows: payments(
      'Example Video',
      'ENTERTAINMENT',
      alternating(
        onDay(
          [
            '2025-07',
            '2025-08',
            '2025-10',
            '2026-01',
            '2026-02',
            '2026-03',
            '2026-04',
            '2026-05',
            '2026-06',
            '2026-07',
            '2026-08',
            '2026-09',
          ],
          10,
        ),
        ['-7.99', '-13.99'],
      ),
    ),
    year: '€132',
    months: ['Aug 25', 'Jan 26', 'Mar 26', 'May 26', 'Sep 26'],
  },
  {
    kind: 'a yearly bill paid early once',
    name: 'Example Domain',
    rows: payments('Example Domain', 'SERVICES', [
      ['2024-01-10', '-10.00'],
      ['2024-12-30', '-18.00'],
      ['2026-01-10', '-13.00'],
    ]),
    year: '€13',
    months: ['Jan 24', 'Jan 25', 'Jan 26'],
  },
];

for (const {kind, name, rows, year, months} of histories) {
  test(`drills ${kind} through to exactly its payments`, async ({page, bankData}) => {
    const ids = await addSeries(bankData, rows);
    await page.clock.setFixedTime(new Date(`${AS_OF}T10:00:00Z`));
    await page.goto('/upcoming');
    await showAllRecurring(page);

    await openListedSeries(page, name);
    await expect(properties(page).filter({hasText: 'Per year'})).toHaveText(
      `Per yearabout ${year}`,
    );
    await expect(paymentChart(page)).toHaveAccessibleName(
      new RegExp(`^${rows.length} payments from`),
    );
    await expect(monthLabels(page)).toHaveText(months);
    await expectMonthLabelsFit(page);
    await atLargeText(page, () => expectMonthLabelsFit(page));
    const newest = [...ids].reverse();
    await expect(listedPayments(page, name).first()).toBeVisible();
    expect(await listedIds(page, name)).toEqual(
      newest.slice(0, await listedPayments(page, name).count()),
    );
    await expect(listedPayments(page, name).first()).toContainText(
      formatBankTransactionCompactDate(rows[rows.length - 1].bookingDate),
    );

    await detail(page)
      .getByRole('link', {name: `All ${rows.length}`, exact: true})
      .click();
    await expect(page).toHaveURL(/[?&]recurringSeriesKey=[0-9a-f]{32}/);
    await expect(transactionList(page).rows).toHaveCount(rows.length);
    await expect(transactionList(page).rows.filter({hasText: name})).toHaveCount(rows.length);
    await page.goBack();
    await expect(detail(page)).toContainText(name);
    await closeDetails(page);
  });
}

const longHistory = 'Example Insurance';

async function openLongHistory(
  page: Page,
  bankData: (data: TestBankDataRequest) => Promise<TestBankDataResponse>,
) {
  const rows = payments(
    longHistory,
    'INSURANCE',
    alternating(monthsFrom(2023, 12, 3, 35), ['-8.00', '-11.00']),
  );
  const ids = await addSeries(bankData, rows);
  await page.clock.setFixedTime(new Date(`${AS_OF}T10:00:00Z`));
  await page.goto('/upcoming');
  await openSeries(page, longHistory);
  return (count: number) => [...ids].reverse().slice(0, count);
}

test('a long history states its monthly and yearly cost from the usual amount and charts its last 12 payments', async ({
  page,
  bankData,
}) => {
  await openLongHistory(page, bankData);
  await expect(properties(page).filter({hasText: 'Per year'})).toHaveText('Per yearabout €114');
  await expect(paymentChart(page)).toHaveAccessibleName(/^12 payments from/);
  await expect(monthLabels(page)).toHaveText(['Dec', 'Feb', 'Apr', 'Jun', 'Aug', 'Oct']);
  await expectMonthLabelsFit(page);
  await closeDetails(page);
  await showAllRecurring(page);
  await expect(costOf(page)).toHaveText('Monthly bills cost about€24.49€293.88 a year');
});

test('a varying bill from a statement file that gives only value dates charts every payment', async ({
  page,
  freshAccount: _account,
}) => {
  const dated = alternating(monthsFrom(2026, 5, 10, 6), ['-80.00', '-110.00']);
  await importStatements(page.request, [
    statementFile(
      'statement.xml',
      camt053({
        entries: dated.map(([day, amount]) => ({
          amount,
          day,
          valueDateOnly: true,
          info: longHistory,
        })),
      }),
    ),
  ]);
  await page.clock.setFixedTime(new Date(`${AS_OF}T10:00:00Z`));
  await page.goto('/upcoming');
  await showAllRecurring(page);
  await openListedSeries(page, longHistory);
  await expect(listedPayments(page, longHistory)).toHaveCount(dated.length);
  await expect(paymentChart(page)).toHaveAccessibleName(/^6 payments from 10 May to 10 Oct,/);
});

test('a long history lists its newest payments and loads the rest while scrolling, with the focus kept', async ({
  page,
  bankData,
}) => {
  const release = await holdRequests(page, /\/bank-transactions\?.*pageIndex(%5D|\])=1(&|$)/);
  const newest = await openLongHistory(page, bankData);
  const listed = listedPayments(page, longHistory);
  await expect(listed.first()).toBeAttached();
  await expect(detail(page).getByRole('link', {name: 'All 35', exact: true})).toBeVisible();
  expect(await listed.count()).toBeLessThanOrEqual(20);

  const first = listed.first().getByRole('link');
  await first.focus();
  const loading = detail(page).getByRole('status').filter({hasText: 'Loading more payments'});
  try {
    await wheelDetailsTo(page, listed.nth(19), 1500);
    await expect(loading).toBeAttached();
  } finally {
    release();
  }
  await wheelDetailsTo(page, listed.nth(34), 1500);
  await expect(loading).toHaveCount(0);
  await expect(listed).toHaveCount(35);
  expect(await listedIds(page, longHistory)).toEqual(newest(35));
  await expect(first).toBeFocused();
});

test('All 35 opens every payment in Transactions, and Back shows the recurring payment again', async ({
  page,
  bankData,
}) => {
  await openLongHistory(page, bankData);
  await detail(page).getByRole('link', {name: 'All 35', exact: true}).click();
  await expect(transactionList(page).rows.filter({hasText: longHistory})).toHaveCount(35);
  await page.goBack();
  await expect(detail(page)).toContainText(longHistory);
  await expect(listedPayments(page, longHistory).first()).toBeVisible();
});

for (const width of [390, 1280]) {
  test(`at ${width}px a listed payment opens at its address, Back returns to it in the same place, and Back again closes the recurring payment`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 844});
    const newest = await openLongHistory(page, bankData);
    const eighth = listedPayments(page, longHistory).nth(7);
    const link = eighth.getByRole('link');
    const id = newest(8)[7];
    await wheelDetailsTo(page, eighth, 120);
    await expectLoaded(detail(page));
    // Playwright: a click first scrolls its target clear of the scroll padding, which a mouse doesn't.
    await link.click({trial: true});
    const place = await boxOf(eighth);
    const release = await holdRequests(page, `**/bank-transactions/${id}`);
    const payment = transactionDetails(page);
    try {
      await link.click();
      await expect(page).toHaveURL(new RegExp(`[?&]series=[0-9a-f]{32}&open=transaction.${id}`));
      await expect(detail(page)).toHaveCount(0);
    } finally {
      release();
    }
    await expect(payment.amount).toHaveText('-€11.00');

    await transactionDetails(page).back.click();
    await expect(page).not.toHaveURL(/[?&](payment|open)=/);
    await expect(link).toBeFocused();
    await animationsSettled(detail(page));
    expect(layoutShifts(place, await boxOf(eighth))).toEqual([]);

    await link.press('Enter');
    await expect(payment.amount).toHaveText('-€11.00');
    await page.goBack();
    await expect(link).toBeFocused();
    await animationsSettled(detail(page));
    expect(layoutShifts(place, await boxOf(eighth))).toEqual([]);
    await page.goBack();
    await expect(detail(page)).toBeHidden();
    await expect(page).toHaveURL(/\/upcoming$/);
    await expect(row(page, longHistory).first().getByRole('button').first()).toBeFocused();
  });

  test(`at ${width}px closing a payment opened from a link to its recurring payment leaves Upcoming, and Back returns to the page before`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 844});
    await openLongHistory(page, bankData);
    const link = page.url();
    await page.goto('/accounts');
    await expect(page.getByRole('heading', {name: 'Accounts', level: 1})).toBeVisible();
    await page.goto(link);
    await listedPayments(page, longHistory).first().getByRole('link').click();
    await transactionDetails(page).close.click();
    await expect(page).toHaveURL(/\/upcoming$/);
    await expect(detail(page)).toBeHidden();
    await page.goBack();
    await expect(page).toHaveURL(/\/accounts$/);
  });
}

test('a listed payment pressed for a new tab opens there in Transactions', async ({
  page,
  bankData,
}) => {
  await openLongHistory(page, bankData);
  const opened = page.context().waitForEvent('page');
  await listedPayments(page, longHistory)
    .first()
    .getByRole('link')
    .click({modifiers: ['ControlOrMeta']});
  await expect(await opened).toHaveURL(/\/transactions\?.*transactionId=/);
  await expect(page).not.toHaveURL(/[?&](payment|open)=/);
  await expect(detail(page)).toBeVisible();
});

test('a listed payment stays open after a reload, and Back still returns to the recurring payment', async ({
  page,
  bankData,
}) => {
  await openLongHistory(page, bankData);
  const {amount} = transactionDetails(page);
  await listedPayments(page, longHistory).last().getByRole('link').click();
  await expect(amount).toHaveText('-€11.00');
  await page.reload();
  await expect(amount).toHaveText('-€11.00');
  await transactionDetails(page).back.click();
  await expect(detail(page)).toBeVisible();
});

test('a link to a payment that is not a transaction opens the recurring payment and drops the payment from the address', async ({
  page,
  bankData,
}) => {
  await openLongHistory(page, bankData);
  const series = new URL(page.url()).searchParams.get('series')!;
  await page.goto(`/upcoming?series=${series}&payment=totals`);
  await expect(detail(page)).toBeVisible();
  await expect(page).not.toHaveURL(/[?&](payment|open)=/);
});

test('details open on a wide screen become a sheet on a phone that a finger scrolls to the oldest payment', async ({
  page,
  bankData,
  browserName,
}) => {
  await openLongHistory(page, bankData);
  await page.setViewportSize({width: 390, height: 844});
  const sheet = page.getByRole('dialog', {name: 'Recurring payment'});
  await expect(sheet).toContainText(longHistory);
  await expect(monthLabels(page)).toHaveText(['Dec', 'Feb', 'Apr', 'Jun', 'Aug', 'Oct']);
  const oldest = listedPayments(page, longHistory).filter({hasText: '3 Dec 2023'});
  const area = {x: 0, y: 200, width: 390, height: 600};
  await expect(async () => {
    await scrollUnderFinger(page, area, browserName);
    await expect(oldest).toBeInViewport({timeout: 100});
  }).toPass({timeout: 8000, intervals: [100]});
  await expect(sheet).toBeVisible();
});

test('details that become a sheet before the browser announces its new width list every payment', async ({
  page,
  bankData,
}) => {
  await page.addInitScript(() => {
    MediaQueryList.prototype.addEventListener = () => undefined;
  });
  const newest = await openLongHistory(page, bankData);
  const listed = listedPayments(page, longHistory);
  await expect(listed.first()).toBeVisible();
  await page.setViewportSize({width: 390, height: 844});
  await expect(page.getByRole('dialog', {name: 'Recurring payment'})).toContainText(longHistory);
  await wheelDetailsTo(page, listed.nth(34), 1500);
  expect(await listedIds(page, longHistory)).toEqual(newest(35));
});

test('the wheel scrolls the sheet to its oldest payment', async ({page, bankData}) => {
  await page.setViewportSize({width: 390, height: 844});
  await openLongHistory(page, bankData);
  const oldest = listedPayments(page, longHistory).filter({hasText: '3 Dec 2023'});
  await page.mouse.move(195, 500);
  await expect(async () => {
    await page.mouse.wheel(0, 1500);
    await expect(oldest).toBeInViewport({timeout: 100});
  }).toPass({timeout: 8000, intervals: [100]});
});

test('a later page of payments that fails keeps the listed ones and waits for Try again', async ({
  page,
  bankData,
}) => {
  const later = await failLaterPages(page, '**/bank-transactions?**', (params) => {
    const index = params.get('pagination[pageIndex]');
    return params.has('filter[recurringSeriesKey]') && index !== '0' ? index : null;
  });
  const newest = await openLongHistory(page, bankData);
  const listed = listedPayments(page, longHistory);
  const tryAgain = detail(page).getByRole('button', {name: 'Try again'});
  await wheelDetailsTo(page, tryAgain, 1500);
  await expect(
    detail(page).getByText(/^Couldn't load more payments\. Too many requests/),
  ).toBeVisible();
  await expect(listed).toHaveCount(20);
  const asked = later.pages.length;
  await page.mouse.wheel(0, -3000);
  await expect(tryAgain).not.toBeInViewport();
  await wheelDetailsTo(page, tryAgain, 1500);
  expect(later.pages).toHaveLength(asked);
  expect(await countAfterToasts(page, toasts(page))).toBe(0);

  later.failing = false;
  await tryAgain.click();
  await expect(tryAgain).toBeHidden();
  await wheelDetailsTo(page, listed.nth(34), 1500);
  await expect(listed).toHaveCount(35);
  expect(await listedIds(page, longHistory)).toEqual(newest(35));
});

test('opens a series as a removable filter on the transactions list', async ({page, bankData}) => {
  const name = 'Example Weekly Bill';
  await addSeries(
    bankData,
    payments(name, 'SERVICES', [
      ['2026-09-24', '-12.00'],
      ['2026-10-01', '-12.00'],
      ['2026-10-08', '-12.00'],
    ]),
  );
  await page.clock.setFixedTime(new Date(`${AS_OF}T10:00:00Z`));
  await page.goto('/upcoming');
  await showAllRecurring(page);
  await expect(row(allRecurring(page), name)).toContainText('Weekly');
  await expect(row(allRecurring(page), name)).toContainText('€52.00€12.00 each');

  await openListedSeries(page, name);
  await detail(page).getByRole('link', {name: 'All 3', exact: true}).click();
  await expect(page).toHaveURL(/[?&]recurringSeriesKey=[0-9a-f]{32}/);
  const list = transactionList(page);
  await expect(list.rows).toHaveCount(3);
  await expect(list.rows.filter({hasText: name})).toHaveCount(3);

  await expect(list.filters).toBeVisible();
  await filterChip(page, 'One recurring payment').click();
  await expect(page).not.toHaveURL(/recurringSeriesKey/);
  await expect(list.rows).toHaveCount(3 + otherActivity.length);
});

test('recurring income is a filter by that name, also after a reload', async ({page, bankData}) => {
  const name = 'Example Employer';
  await addSeries(
    bankData,
    payments(name, 'INCOME', [
      ['2026-07-25', '2100.00'],
      ['2026-08-25', '2100.00'],
      ['2026-09-25', '2100.00'],
    ]),
  );
  await page.clock.setFixedTime(new Date(`${AS_OF}T10:00:00Z`));
  await page.goto('/upcoming?kind=income');
  await openSeries(page, name);
  await detail(page).getByRole('link', {name: 'All 3', exact: true}).click();
  const chip = page.getByRole('button', {name: 'Remove recurring income, One recurring income'});
  await expect(chip).toBeVisible();
  await page.reload();
  await expect(chip).toBeVisible();
  await expect(transactionList(page).rows).toHaveCount(3);
});

test('while the recurring lists fail, the filter takes its name from its payments, keeps it in a search that finds none, and names neither kind when none were read', async ({
  page,
  bankData,
}) => {
  await addSeries(
    bankData,
    payments('Example Employer', 'INCOME', [
      ['2026-07-25', '2100.00'],
      ['2026-08-25', '2100.00'],
      ['2026-09-25', '2100.00'],
    ]),
  );
  await page.clock.setFixedTime(new Date(`${AS_OF}T10:00:00Z`));
  await page.goto('/upcoming?kind=income');
  await openSeries(page, 'Example Employer');
  await detail(page).getByRole('link', {name: 'All 3', exact: true}).click();
  await expect(filterChip(page, 'One recurring income')).toBeVisible();
  const lists = '**/recurring-series?**';
  await rateLimited(page, lists);
  const release = await holdRequests(page, /\/bank-transactions\?/);
  const filters = page.getByRole('group', {name: 'Filters in force'});
  try {
    const refused = page.waitForResponse(lists);
    await page.reload();
    await refused;
    await expect.poll(() => release.held.length).toBeGreaterThan(0);
    await expect(filters).toHaveText('');
  } finally {
    release();
  }
  await expect(filters).toHaveText('One recurring income');

  await transactionList(page).search.fill('Nothing by this name');
  await expect(page).toHaveURL(/search=Nothing/);
  await expect(transactionList(page).rows).toHaveCount(0);
  await expect(filters).toHaveText('One recurring income');

  await page.reload();
  await expect(filterChip(page, 'Recurring')).toBeVisible();
  await expect(filters).not.toContainText('One recurring');
});

test('a series that no longer exists fails at once, keeping the search line and its filter, which can be cleared', async ({
  page,
  bankData,
}) => {
  await bankData(fetchedThrough(AS_OF, otherActivity));
  await page.clock.setFixedTime(new Date(`${AS_OF}T10:00:00Z`));
  const lists = recordQueries(page, /\/bank-transactions$/);
  await page.goto(`/transactions?recurringSeriesKey=${'a'.repeat(32)}`);
  const failure = page.getByText("Couldn't load transactions");
  await expect(failure).toBeVisible();
  expect(await countAfterToasts(page, failure)).toBe(1);
  expect(lists.all, 'a missing series is asked for once').toHaveLength(1);
  await expect(transactionList(page).search).toBeVisible();
  await expect(filterChip(page, 'Recurring')).toBeVisible();

  await page.getByRole('button', {name: 'Clear filters'}).click();
  await expect(page).not.toHaveURL(/recurringSeriesKey/);
  await expect(page.getByText("Couldn't load transactions")).toBeHidden();
  await expect(transactionList(page).rows).toHaveCount(otherActivity.length);
});

test('a switch that failed still says so after a payment and Back, until the page is reloaded', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1280, height: 800});
  await bankData(
    fetchedThrough(
      AS_OF,
      payments(
        'Example Gym',
        'HEALTH',
        onDay(['2026-06', '2026-07', '2026-08', '2026-09'], 20).map((date) => [date, '-30.00']),
      ),
    ),
  );
  await page.clock.setFixedTime(new Date(`${AS_OF}T10:00:00Z`));
  await errorReply(page, '**/recurring-series/*/hidden', {status: 500});
  await page.goto('/upcoming');
  await openSeries(page, 'Example Gym');
  const hide = hideSwitch(page);
  await hide.click();
  await expect(hide).toHaveAccessibleDescription(/Couldn't hide it/);
  await detail(page)
    .getByRole('list', {name: 'Payments to Example Gym'})
    .getByRole('link')
    .first()
    .click();
  await transactionDetails(page).back.click();
  await expect(hide).toHaveAccessibleDescription(/Couldn't hide it/);

  await page.reload();
  await expect(hide).toHaveAccessibleDescription(
    "It goes on, but isn't listed or counted in Upcoming",
  );
});
