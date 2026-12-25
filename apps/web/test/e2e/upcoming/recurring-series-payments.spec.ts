import type {Page} from '@playwright/test';
import type {
  TestBankDataRequest,
  TestBankDataResponse,
  TestBankTransactionInput,
} from '@wisp/contracts';

import {formatBankTransactionCompactDate} from '../../../src/features/banking/utils/formatters';
import {fetchedThrough, onDay, payments} from '../../data/recurring-bank-data.data';
import {expect, test, transactionList} from '../../fixtures';
import {expectFailedPageRetried, failLaterPages, holdRequests} from '../../utils/api-mocks';
import {animationsSettled, boxOf} from '../../utils/layout';
import {recordQueries} from '../../utils/requests';
import {camt053, importStatements, statementFile} from '../../utils/statement-files';
import {countAfterToasts, toasts} from '../../utils/toasts';
import {filterChip} from '../../utils/transaction-filters';
import {
  closeDetails,
  detail,
  hideSwitch,
  monthLabels,
  openSeries,
  properties,
  row,
  showAllRecurring,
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

async function expectMonthLabelsApart(page: Page) {
  await animationsSettled(detail(page));
  const labels = await Promise.all((await monthLabels(page).all()).map(boxOf));
  const chart = await boxOf(detail(page).locator('svg.recharts-surface'));
  for (const [at, box] of labels.slice(1).entries())
    expect(box.x).toBeGreaterThan(labels[at].x + labels[at].width);
  expect(labels[0].x).toBeGreaterThanOrEqual(chart.x);
  expect(labels[labels.length - 1].x + labels[labels.length - 1].width).toBeLessThanOrEqual(
    chart.x + chart.width,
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
    more: false,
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
    year: '€108',
    months: ['Jun', 'Jul', 'Aug', 'Sep'],
    more: false,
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
    months: ['Apr', 'Jun', 'Aug', 'Oct'],
    more: false,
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
    months: ['Oct 25', 'Mar 26', 'Jun 26', 'Sep 26'],
    more: true,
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
    more: false,
  },
];

for (const {kind, name, rows, year, months, more} of histories) {
  test(`drills ${kind} through to exactly its payments`, async ({page, bankData}) => {
    const ids = await addSeries(bankData, rows);
    await page.clock.setFixedTime(new Date(`${AS_OF}T10:00:00Z`));
    await page.goto('/upcoming');
    await showAllRecurring(page);

    await openSeries(page, name);
    await expect(properties(page).filter({hasText: 'Per year'})).toHaveText(
      `Per yearabout ${year}`,
    );
    await expect(
      detail(page).getByRole('img', {name: new RegExp(`^${rows.length} payments from`)}),
    ).toBeVisible();
    await expect(monthLabels(page)).toHaveText(months);
    await expectMonthLabelsApart(page);
    const newest = [...ids].reverse().slice(0, 10);
    await expect(listedPayments(page, name)).toHaveCount(newest.length);
    expect(await listedIds(page, name)).toEqual(newest);
    await expect(listedPayments(page, name).first()).toContainText(
      formatBankTransactionCompactDate(rows[rows.length - 1].bookingDate),
    );
    await expect(detail(page).getByRole('button', {name: 'Load more'})).toBeVisible({
      visible: more,
    });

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

const openPayment = (page: Page) =>
  page
    .getByRole('complementary', {name: 'Recurring payment'})
    .filter({has: page.getByRole('button', {name: 'Close transaction details'})});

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

test('a long history states its yearly cost and charts its last 12 payments', async ({
  page,
  bankData,
}) => {
  await openLongHistory(page, bankData);
  await expect(properties(page).filter({hasText: 'Per year'})).toHaveText('Per yearabout €96');
  await expect(detail(page).getByRole('img', {name: /^12 payments from/})).toBeVisible();
  await expect(monthLabels(page)).toHaveText(['Dec', 'Feb', 'Apr', 'Jun', 'Aug', 'Oct']);
  await expectMonthLabelsApart(page);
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
  await openSeries(page, longHistory);
  await expect(listedPayments(page, longHistory)).toHaveCount(dated.length);
  await expect(
    detail(page).getByRole('img', {name: /^6 payments from 10 May to 10 Oct,/}),
  ).toBeVisible();
});

test('a long history lists its newest ten payments and loads the rest page by page', async ({
  page,
  bankData,
}) => {
  const newest = await openLongHistory(page, bankData);
  const listed = listedPayments(page, longHistory);
  await expect(listed).toHaveCount(10);
  expect(await listedIds(page, longHistory)).toEqual(newest(10));

  await expect(detail(page).getByRole('link', {name: 'All 35', exact: true})).toBeVisible();

  const loadMore = detail(page).getByRole('button', {name: 'Load more'});
  for (const count of [20, 30, 35]) {
    await loadMore.click();
    await expect(listed).toHaveCount(count);
    expect(await listedIds(page, longHistory)).toEqual(newest(count));
  }
  await expect(loadMore).toBeHidden();
});

test('All 35 opens every payment in Transactions, and Back shows the recurring payment with its first ten again', async ({
  page,
  bankData,
}) => {
  await openLongHistory(page, bankData);
  const listed = listedPayments(page, longHistory);
  await detail(page).getByRole('button', {name: 'Load more'}).click();
  await expect(listed).toHaveCount(20);
  await detail(page).getByRole('link', {name: 'All 35', exact: true}).click();
  await expect(transactionList(page).rows.filter({hasText: longHistory})).toHaveCount(35);
  await page.goBack();
  await expect(detail(page)).toContainText(longHistory);
  await expect(listed).toHaveCount(10);
});

test('a listed payment opens at its address, and Back returns focus to it', async ({
  page,
  bankData,
}) => {
  const newest = await openLongHistory(page, bankData);
  const listed = listedPayments(page, longHistory);
  await expect(listed).toHaveCount(10);
  const last = listed.last();
  const lastId = newest(10)[9];
  const release = await holdRequests(page, `**/bank-transactions/${lastId}`);
  const lastLink = last.getByRole('link');
  const payment = openPayment(page);
  await lastLink.click();
  await expect(page).toHaveURL(/[?&]series=[0-9a-f]{32}/);
  await expect(page).toHaveURL(new RegExp(`[?&]payment=${lastId}`));
  try {
    await expect(payment).toContainText('-€11.00');
  } finally {
    release();
  }
  await page.getByRole('button', {name: 'Back to recurring payment'}).click();
  await expect(page).not.toHaveURL(/[?&]payment=/);
  await expect(detail(page)).toBeVisible();
  await expect(lastLink).toBeFocused();
});

test('a listed payment stays open after a reload, and Back still returns to the recurring payment', async ({
  page,
  bankData,
}) => {
  await openLongHistory(page, bankData);
  const payment = openPayment(page);
  await listedPayments(page, longHistory).last().getByRole('link').click();
  await expect(payment).toContainText('-€11.00');
  await page.reload();
  await expect(payment).toContainText('-€11.00');
  await page.getByRole('button', {name: 'Back to recurring payment'}).click();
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
  await expect(page).not.toHaveURL(/[?&]payment=/);
});

test('details open on a wide screen become a sheet on a phone that scrolls down to the oldest listed payment', async ({
  page,
  bankData,
}) => {
  await openLongHistory(page, bankData);
  await expect(monthLabels(page)).toHaveText(['Dec', 'Feb', 'Apr', 'Jun', 'Aug', 'Oct']);
  const listed = listedPayments(page, longHistory);
  await page.setViewportSize({width: 390, height: 844});
  await expect(monthLabels(page)).toHaveText(['Dec', 'Feb', 'Apr', 'Jun', 'Aug', 'Oct']);
  const sheet = page.getByRole('dialog');
  await expect(listed).toHaveCount(10);
  const oldest = listed.last();
  await expect
    .poll(async () => {
      const {y, height} = await boxOf(sheet);
      return Math.round(y + height);
    })
    .toBeLessThanOrEqual(844 + 1);
  await expect(oldest).not.toBeInViewport();
  const box = await boxOf(sheet);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let step = 0; step < 10; step++) await page.mouse.wheel(0, 600);
  await expect(oldest).toBeInViewport();
});

test('a later page of a recurring payment’s payments that fails keeps the listed ones and tries that page again', async ({
  page,
  bankData,
}) => {
  const name = 'Example Insurance';
  const ids = await addSeries(
    bankData,
    payments(
      name,
      'INSURANCE',
      monthsFrom(2023, 2, 3, 45).map((date) => [date, '-9.00']),
    ),
  );
  const newest = (count: number) => [...ids].reverse().slice(0, count);
  await page.clock.setFixedTime(new Date(`${AS_OF}T10:00:00Z`));
  const releaseLast = await holdRequests(page, '**/bank-transactions?**', {
    when: (request) => new URL(request.url()).searchParams.get('pagination[pageIndex]') === '2',
  });
  const later = await failLaterPages(page, '**/bank-transactions?**', (params) => {
    const index = params.get('pagination[pageIndex]');
    return index === '0' ? null : index;
  });
  await page.goto('/upcoming');
  await openSeries(page, name);
  const listed = listedPayments(page, name);
  await expect(listed).toHaveCount(10);
  await expect(detail(page).getByRole('link', {name: 'All 45', exact: true})).toBeVisible();
  await detail(page).getByRole('button', {name: 'Load more'}).click();
  await expect(listed).toHaveCount(20);
  expect(await listedIds(page, name)).toEqual(newest(20));
  await expectFailedPageRetried(detail(page), listed, later, {loaded: 20, after: 30});
  expect(await listedIds(page, name)).toEqual(newest(30));
  const loadMore = detail(page).getByRole('button', {name: 'Load more'});
  await loadMore.click();
  await expect(listed).toHaveCount(40);
  try {
    await loadMore.click();
    await expect(loadMore).toHaveAttribute('aria-busy', 'true');
    await expect(listed).toHaveCount(40);
  } finally {
    releaseLast();
  }
  await expect(listed).toHaveCount(45);
  expect(await listedIds(page, name)).toEqual(newest(45));
  await expect(loadMore).toBeHidden();
});

test('a later page that fails is told once, so a closed message stays closed and Undo of hiding shows', async ({
  page,
  bankData,
}) => {
  const name = 'Example Insurance';
  const dates = monthsFrom(2025, 2, 3, 21).map((date): [string, string] => [date, '-9.00']);
  await addSeries(bankData, payments(name, 'INSURANCE', dates));
  await page.clock.setFixedTime(new Date(`${AS_OF}T10:00:00Z`));
  await failLaterPages(page, '**/bank-transactions?**', (params) => {
    const index = params.get('pagination[pageIndex]');
    return index === '0' ? null : index;
  });
  await page.goto('/upcoming');
  await openSeries(page, name);
  const loadMore = detail(page).getByRole('button', {name: 'Load more'});
  await loadMore.click();
  await expect(listedPayments(page, name)).toHaveCount(20);
  await loadMore.click();
  const failure = toasts(page).filter({hasText: "Couldn't load more."});
  await expect(failure).toBeVisible();
  await toasts(page).getByRole('button', {name: 'Close'}).click();
  await expect(failure).toBeHidden();

  await hideSwitch(page).click();
  await expect(toasts(page).getByRole('button', {name: 'Undo'})).toBeVisible();
  await expect(hideSwitch(page)).toBeEnabled();
  expect(await countAfterToasts(page, page.getByText("Couldn't load more."))).toBe(0);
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
  await expect(row(page, name)).toContainText('Weekly');
  await expect(row(page, name)).toContainText('€52.00€12.00 each');

  await openSeries(page, name);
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
  await expect(filterChip(page, 'One recurring payment')).toBeVisible();

  await page.getByRole('button', {name: 'Clear filters'}).click();
  await expect(page).not.toHaveURL(/recurringSeriesKey/);
  await expect(page.getByText("Couldn't load transactions")).toBeHidden();
  await expect(transactionList(page).rows).toHaveCount(otherActivity.length);
});
