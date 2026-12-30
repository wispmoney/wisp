import type {Locator, Page} from '@playwright/test';
import type {TestBankDataRequest, TestBankDataResponse} from '@wisp/contracts';

import {TODAY, history, shopRow} from '../../data/test-bank-data.data';
import {
  expect,
  filterPanel,
  rowParts,
  sortMenu,
  test,
  transactionDetails,
  transactionList,
  transactionRow,
} from '../../fixtures';
import {errorReply, failLaterPages, holdRequests, rateLimited} from '../../utils/api-mocks';
import {boxOf, layoutShifts, setTextSize, visibleText, wheelPage} from '../../utils/layout';
import {recordQueries} from '../../utils/requests';
import {countAfterToasts} from '../../utils/toasts';
import {openBankDetails} from '../../utils/transaction-details';
import {editChip, filterChip} from '../../utils/transaction-filters';

const SAVINGS_IBAN = 'NL91ABNA0417164300';
const HISTORY_TOTALS =
  'In this view Spending €1,190.00 Income €25.00 Left over -€1,165.00 120 transactions';
const SHOPPING_TOTALS =
  'In this view Spending €400.00 Income €0.00 Left over -€400.00 40 transactions';
const TOTALS = /\/bank-transactions\/totals(\?|$)/;
const REVIEW_COUNTS = /\/bank-transactions\/review-counts$/;
const LIST = /\/bank-transactions\?/;
const DAY_TOTALS = /\/bank-transactions\/day-totals(\?|$)/;

// Playwright: page.route misses requests a service worker answers.
test.use({timezoneId: 'Europe/Amsterdam', serviceWorkers: 'block'});

type BankData = (request: TestBankDataRequest) => Promise<TestBankDataResponse>;

const markOf = (mark: Locator) =>
  mark.evaluate((element) => {
    const {color, backgroundColor} = getComputedStyle(element);
    return {color, fill: backgroundColor};
  });

const markColours = (page: Page, category?: string) =>
  page.evaluate((name) => {
    const main = document.querySelector('main')!;
    const looksOf = (color: string, backgroundColor: string) => {
      const probe = main.appendChild(document.createElement('span'));
      Object.assign(probe.style, {color, backgroundColor});
      const computed = getComputedStyle(probe);
      const looks = {color: computed.color, fill: computed.backgroundColor};
      probe.remove();
      return looks;
    };
    const tone = `var(--color-category-${name})`;
    return {
      pale: name
        ? looksOf(tone, `color-mix(in srgb, ${tone} 12%, var(--color-paper))`)
        : looksOf('var(--color-ink-soft)', 'var(--color-surface)'),
      solid: looksOf('var(--color-paper)', name ? tone : 'var(--color-ink-quiet)'),
    };
  }, category);

function recordLedger(page: Page) {
  return {
    list: recordQueries(page, /\/bank-transactions$/),
    totals: recordQueries(page, /\/bank-transactions\/totals$/),
    dayTotals: recordQueries(page, /\/bank-transactions\/day-totals$/),
  };
}

async function openHistory(page: Page) {
  await page.clock.setFixedTime(TODAY);
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/transactions');
  await expect.poll(() => visibleText(transactionList(page).totals)).toBe(HISTORY_TOTALS);
}

async function openWithDate(page: Page, date: {from?: string; to: string}) {
  await page.clock.setFixedTime(TODAY);
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto(`/transactions?date=${encodeURIComponent(JSON.stringify(date))}`);
}

async function groupedHistory(page: Page, bankData: BankData) {
  const rows = history();
  rows[2] = {...rows[2], counterpartyIban: SAVINGS_IBAN};
  rows[3] = {...rows[3], category: null};
  await bankData({
    accounts: [
      {
        name: 'A. Example',
        details: 'Joint savings',
        transactions: [
          ...rows.slice(0, 2),
          {
            amount: '-10.00',
            bookingDate: null,
            transactionDate: '2026-11-10',
            pending: true,
            description: 'Example Pending',
          },
          ...rows.slice(2, 6),
          shopRow(121, '2026-11-10', {
            transactionDate: '2026-11-08',
            description: 'Example Paid Sunday',
          }),
          ...rows.slice(8),
        ],
      },
      {iban: SAVINGS_IBAN},
    ],
  });
  const requests = recordLedger(page);
  const list = transactionList(page);
  await page.clock.setFixedTime(TODAY);
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/transactions');

  return {
    requests,
    list,
    row: (index: number) => transactionRow(page, `Example Shop ${index + 1}`),
  };
}

test('groups the first fifty rows by day, newest first, each under its day’s total, with the totals of all dates', async ({
  page,
  bankData,
}) => {
  const {requests, list} = await groupedHistory(page, bankData);
  await expect(list.rows).toHaveCount(50);
  await expect(list.dayHeadings).toHaveText([
    'Today',
    'Yesterday',
    'Sun 8 Nov',
    'Thu 1 Oct',
    'Wed 31 Dec 2025',
  ]);
  for (const [index, name] of [
    'Tuesday 10 November',
    'Monday 9 November',
    'Sunday 8 November',
    'Thursday 1 October',
    'Wednesday 31 December 2025',
  ].entries())
    await expect(list.days.nth(index)).toHaveAccessibleName(name);
  const todayList = list.day('Tuesday 10 November').getByRole('list');
  await expect(todayList).toHaveCSS('border-top-width', '0px');
  await expect(todayList).toHaveCSS('border-top-left-radius', '0px');
  await expect(list.dayTotals).toHaveText([
    'Day total -€30.00',
    'Day total -€10.00',
    'Day total +€5.00',
    'Day total -€400.00',
    'Day total -€20.00',
  ]);
  expect(requests.dayTotals.last()?.get('filter[date][from]')).toBe('2025-12-31');
  expect(requests.dayTotals.last()?.get('filter[date][to]')).toBe('2026-11-10');
  await expect
    .poll(() => visibleText(list.totals))
    .toBe('In this view Spending €1,180.00 Income €25.00 Left over -€1,155.00 120 transactions');
  const colorOf = (locator: Locator) =>
    locator.evaluate((element) => getComputedStyle(element).color);
  const income = await colorOf(list.totals.getByText('€25.00', {exact: true}));
  expect(await colorOf(list.totals.getByText('€1,180.00', {exact: true}))).not.toBe(income);
  expect(await colorOf(list.dayTotals.nth(2))).toBe(await colorOf(list.dayTotals.first()));
});

test('marks each row’s category: a pale mark in its column and a solid one at the start, grey for an own transfer and one with no category', async ({
  page,
  bankData,
}) => {
  const {row} = await groupedHistory(page, bankData);
  await expect(row(0).line).toHaveText('Shopping');
  await expect(row(0).categoryMark.locator('svg')).toBeVisible();
  const shopping = await markColours(page, 'shopping');
  expect(await markOf(row(0).categoryMark)).toEqual(shopping.pale);
  expect(await markOf(row(0).tile)).toEqual(shopping.solid);
  const grey = await markColours(page);
  expect(grey).not.toEqual(shopping);
  for (const [index, label] of [
    [2, 'Own transfer'],
    [3, 'Uncategorized'],
  ] as const) {
    await expect(row(index).line).toHaveText(label);
    await expect(row(index).categoryMark.locator('svg')).toBeVisible();
    expect(await markOf(row(index).categoryMark), label).toEqual(grey.pale);
    expect(await markOf(row(index).tile), label).toEqual(grey.solid);
  }
  await expect(row(1).line).toHaveText('Uncategorized');
  expect(await markOf(row(1).categoryMark)).toEqual(grey.pale);
  expect(await row(1).categoryMark.innerHTML()).toBe(await row(3).categoryMark.innerHTML());
  expect((await boxOf(row(1).categoryMark)).width).toBe((await boxOf(row(0).categoryMark)).width);
});

test('scrolling loads fifty more at a time down to the oldest day, with a pending payment under today and a payment under the day it was paid', async ({
  page,
  bankData,
}) => {
  const {requests, list} = await groupedHistory(page, bankData);
  await expect(list.rows).toHaveCount(50);
  await expect(page.getByRole('button', {name: 'Load more'})).toHaveCount(0);
  await expect(async () => {
    await wheelPage(page.getByRole('main'), 1000);
    expect(await list.rows.count()).toBeGreaterThan(50);
  }).toPass();
  await expect(list.rows).toHaveCount(100);
  expect(requests.list.last()?.get('pagination[pageIndex]')).toBe('1');
  expect(requests.list.last()?.get('pagination[pageSize]')).toBe('50');
  await list.rows.last().getByRole('button').focus();
  await page.keyboard.press('End');
  await expect(list.rows).toHaveCount(120);
  await expect.poll(() => requests.dayTotals.last()?.get('filter[date][from]')).toBe('2025-06-01');
  const june = list.day('Sunday 1 June 2025');
  await expect(june).toHaveCount(1);
  await expect(june.getByText(/^Day total \S/)).toHaveText('Day total -€700.00');
  await expect(list.day('Tuesday 10 November')).toHaveCount(1);
  await expect(list.day('Tuesday 10 November').getByRole('listitem')).toHaveCount(3);
  await expect(
    transactionRow(list.day('Tuesday 10 November'), 'Example Pending').root,
  ).toBeVisible();
  await expect(
    transactionRow(list.day('Sunday 8 November'), 'Example Paid Sunday').root,
  ).toBeVisible();
});

for (const width of [390, 1440])
  test(`at ${width}px, End pressed again and again reaches the oldest row`, async ({
    page,
    bankData,
  }) => {
    const transactions = Array.from({length: 400}, (_, index) => shopRow(index, '2026-11-08'));
    await bankData({accounts: [{transactions}]});
    await page.setViewportSize({width, height: 844});
    await page.goto('/transactions');
    const {rows} = transactionList(page);
    await expect(rows).toHaveCount(50);
    await rows.first().getByRole('button').focus();
    await expect(async () => {
      for (let press = 0; press < 20; press++) await page.keyboard.press('End');
      await expect(rows).toHaveCount(400, {timeout: 300});
    }).toPass({intervals: [0]});
  });

test('while the loaded rows are read again, the end of the list shows that more are coming', async ({
  page,
  context,
  bankData,
}) => {
  const {list} = await groupedHistory(page, bankData);
  const more = page.locator('[data-list-end] [data-bone-row]').first();
  await expect(list.rows).toHaveCount(50);
  const release = await holdRequests(page, LIST);
  try {
    await page.clock.setFixedTime(new Date(TODAY).getTime() + 5 * 60_000);
    for (const isOffline of [true, false]) await context.setOffline(isOffline);
    await expect.poll(() => release.held.length).toBe(1);
    await list.rows.first().getByRole('button').focus();
    await page.keyboard.press('End');
    await expect(more).toBeInViewport();
  } finally {
    release();
  }
  await expect(list.rows).toHaveCount(100);
  await expect(more).toHaveCount(0);
});

test('a row from a later page opens its details, and both name its account by the bank’s detail', async ({
  page,
  bankData,
}) => {
  const {list, row} = await groupedHistory(page, bankData);
  await list.loadRows(120);
  await expect(row(110).account).toHaveText('Joint savings');
  const details = transactionDetails(page);
  const release = await holdRequests(page, /\/bank-transactions\/[\da-f-]{36}$/);
  try {
    await row(110).open.click();
    await expect(details.heading('Example Shop 111')).toBeVisible();
    await expect(details.facts).toHaveText(/\s· Joint savings$/);
  } finally {
    release();
  }
  await openBankDetails(page);
  await expect(details.bankFact('Account')).toHaveText('Joint savings');
});

test('Largest in first sorts a fully loaded list without day headings, from its first fifty rows', async ({
  page,
  bankData,
}) => {
  const {list} = await groupedHistory(page, bankData);
  await list.loadRows(120);
  await expect(list.rows).toHaveCount(120);
  const sort = sortMenu(page);
  await sort.open();
  await sort.order('Largest in first').click();
  await expect(list.dayHeadings).toHaveCount(0);
  await expect(list.sorted).toBeVisible();
  await expect(list.rows.first()).toContainText('Example Shop 6');
  await expect(list.rows.first()).toContainText('8 Nov');
  await expect(list.rows).toHaveCount(50);
});

test.describe('on a touch phone', () => {
  test.use({viewport: {width: 390, height: 844}, hasTouch: true});

  test('more rows load as a finger scrolls the list', async ({page, bankData, browserName}) => {
    test.skip(browserName !== 'chromium', 'A finger is sent through Chromium CDP.');
    await bankData({accounts: [{transactions: history()}]});
    const requests = recordLedger(page);
    const {rows} = transactionList(page);
    await page.goto('/transactions');
    await expect(rows).toHaveCount(50);
    const client = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', y?: number) =>
      client.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: y === undefined ? [] : [{x: 195, y}],
      });
    await expect(async () => {
      await touch('touchStart', 640);
      for (let y = 600; y >= 120; y -= 40) await touch('touchMove', y);
      await touch('touchEnd');
      await expect(rows).toHaveCount(120, {timeout: 100});
    }).toPass({intervals: [0]});
    expect(new Set(requests.list.all.map((params) => params.get('pagination[pageIndex]')))).toEqual(
      new Set(['0', '1', '2']),
    );
  });
});

test.describe('west of UTC', () => {
  test.use({timezoneId: 'America/New_York'});

  test('the totals beside the list keep their figures, and the count line waits, until both the filtered list and its totals arrive', async ({
    page,
    bankData,
  }) => {
    await bankData({accounts: [{transactions: history()}]});
    const requests = recordLedger(page);
    await openHistory(page);
    const {totals, rows, summary} = transactionList(page);

    await totals.evaluate((element: HTMLElement) => {
      const read = () => element.innerText.replace(/\s+/g, ' ').trim();
      const lines: string[] = [read()];
      Object.assign(window, {totalsLines: lines});
      new MutationObserver(() => {
        const line = read();
        if (line !== lines[lines.length - 1]) lines.push(line);
      }).observe(element, {subtree: true, childList: true, characterData: true});
    });
    const release = await holdRequests(page, TOTALS);
    await filterPanel(page).open('Category');
    await filterPanel(page).option('Shopping').click();
    await filterPanel(page).close();
    try {
      await expect.poll(() => requests.list.last()?.get('filter[categories][]')).toBe('SHOPPING');
      await expect(rows.nth(1)).toContainText('Example Shop 4');
      expect(await visibleText(totals)).toBe(HISTORY_TOTALS);
      await expect(summary).toHaveCount(0);
    } finally {
      release();
    }
    await expect.poll(() => visibleText(totals)).toBe(SHOPPING_TOTALS);
    await expect(summary).toHaveText('40 transactions · Left over -€400.00');
    expect(await page.evaluate(() => Reflect.get(window, 'totalsLines') as string[])).toEqual([
      HISTORY_TOTALS,
      SHOPPING_TOTALS,
    ]);
    expect(requests.totals.last()?.get('filter[categories][]')).toBe('SHOPPING');
  });

  test("a day header shows only its own rows' total: the old one until filtered rows arrive, then none until theirs loads", async ({
    page,
    bankData,
  }) => {
    const rows = history();
    rows[3] = {...rows[3], bookingDate: '2026-11-08'};
    await bankData({accounts: [{transactions: rows}]});
    const requests = recordLedger(page);
    const list = transactionList(page);
    await page.clock.setFixedTime(TODAY);
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto(`/transactions?cashFlows=${encodeURIComponent('["SPENDING"]')}`);
    const sunday = list.day('Sunday 8 November').getByText(/^Day total \S/);
    await expect(sunday).toHaveText('Day total -€20.00');
    const releaseRows = await holdRequests(page, LIST);
    const release = await holdRequests(page, DAY_TOTALS);
    await filterPanel(page).open('Type');
    await filterPanel(page).choice('Income').click();
    await filterPanel(page).close();
    try {
      await expect
        .poll(() => requests.list.last()?.getAll('filter[cashFlows][]'))
        .toEqual(['SPENDING', 'INCOME']);
      await expect(page.locator('main [aria-busy=true]')).toBeVisible();
      await expect(sunday).toHaveText('Day total -€20.00');
      releaseRows();
      await expect(list.rows).toHaveCount(50);
      await expect(list.day('Sunday 8 November')).toBeVisible();
      await expect(list.dayTotals).toHaveCount(0);
    } finally {
      releaseRows();
      release();
    }
    await expect(sunday).toHaveText('Day total +€5.00');
    await filterChip(page, 'Spending, Income').click();
    await expect.poll(() => visibleText(list.totals)).toBe(HISTORY_TOTALS);
  });

  test('picking This month keeps the figures beside the list until its own totals arrive, then sums the month', async ({
    page,
    bankData,
  }) => {
    await bankData({accounts: [{transactions: history()}]});
    const requests = recordLedger(page);
    await openHistory(page);
    const {totals, rows} = transactionList(page);
    const release = await holdRequests(page, TOTALS);
    try {
      await filterPanel(page).open('Dates');
      await filterPanel(page).choice('This month').click();
      await filterPanel(page).close();
      await expect.poll(() => requests.list.last()?.get('filter[date][from]')).toBe('2026-11-01');
      expect(requests.list.last()?.get('filter[date][to]')).toBe('2026-11-10');
      await expect(rows).toHaveCount(6);
      for (const n of [1, 2, 3, 4, 5, 6])
        await expect(transactionRow(page, `Example Shop ${n}`).root).toBeVisible();
      expect(await visibleText(totals)).toBe(HISTORY_TOTALS);
    } finally {
      release();
    }
    await expect.poll(() => visibleText(totals)).toMatch(/ 6 transactions$/);
    await expect(filterChip(page, 'This month')).toBeVisible();
    expect(requests.totals.last()?.get('filter[date][from]')).toBe('2026-11-01');
    expect(requests.totals.last()?.get('filter[date][to]')).toBe('2026-11-10');
  });

  test('an Until date link sums the days up to it, newest first', async ({page, bankData}) => {
    await bankData({accounts: [{transactions: history()}]});
    const requests = recordLedger(page);
    await openWithDate(page, {to: '2026-11-09'});
    const {totals, rows} = transactionList(page);
    await expect.poll(() => visibleText(totals)).toMatch(/ 118 transactions$/);
    await expect(filterChip(page, 'Until 9 Nov 2026')).toBeVisible();
    expect(requests.totals.last()?.get('filter[date][to]')).toBe('2026-11-09');
    expect(requests.totals.last()?.has('filter[date][from]')).toBe(false);
    expect(requests.list.last()?.get('filter[date][to]')).toBe('2026-11-09');
    expect(requests.list.last()?.has('filter[date][from]')).toBe(false);
    for (const [index, names] of ['34', '34', '56', '56'].entries())
      await expect(rows.nth(index).getByRole('checkbox')).toHaveAccessibleName(
        new RegExp(`^Select Example Shop [${names}]$`),
      );
  });

  test('a one-day date link, as a day or a time, sums that day and names it in a chip', async ({
    page,
    bankData,
  }) => {
    await bankData({accounts: [{transactions: history()}]});
    const requests = recordLedger(page);
    await page.clock.setFixedTime(TODAY);
    await page.setViewportSize({width: 1440, height: 900});
    const {totals, rows} = transactionList(page);
    for (const date of [
      {from: '2026-11-09', to: '2026-11-09'},
      {from: '2026-11-09T05:00:00.000Z', to: '2026-11-09T05:00:00.000Z'},
    ]) {
      requests.list.clear();
      requests.totals.clear();
      await page.goto(`/transactions?date=${encodeURIComponent(JSON.stringify(date))}`);
      await expect.poll(() => visibleText(totals)).toMatch(/ 2 transactions$/);
      await expect(filterChip(page, '9 Nov 2026')).toBeVisible();
      await expect.poll(() => requests.totals.last()?.get('filter[date][from]')).toBe('2026-11-09');
      expect(requests.list.last()?.get('filter[date][from]')).toBe('2026-11-09');
      expect(requests.list.last()?.get('filter[date][to]')).toBe('2026-11-09');
      expect(requests.totals.last()?.get('filter[date][to]')).toBe('2026-11-09');
      await expect(rows).toHaveCount(2);
      for (const n of [3, 4])
        await expect(transactionRow(page, `Example Shop ${n}`).root).toBeVisible();
    }
  });

  test('picking All time for an Until date sums all dates again in the same totals', async ({
    page,
    bankData,
  }) => {
    await bankData({accounts: [{transactions: history()}]});
    await openWithDate(page, {to: '2026-11-10'});
    const {totals} = transactionList(page);
    await expect.poll(() => visibleText(totals)).toBe(HISTORY_TOTALS);
    const sameFigures = await totals.elementHandle();
    await editChip(page, 'Until 10 Nov 2026', 'dates').click();
    await filterPanel(page).choice('All time').click();
    await filterPanel(page).close();
    await expect(transactionList(page).chips).toHaveCount(0);
    await expect.poll(() => visibleText(totals)).toBe(HISTORY_TOTALS);
    expect(await sameFigures.evaluate((line) => line.isConnected)).toBe(true);
  });

  test('a filter that matches nothing shows no totals', async ({page, bankData}) => {
    await bankData({accounts: [{transactions: history()}]});
    const requests = recordLedger(page);
    await openHistory(page);
    const {totals, summary, noMatches} = transactionList(page);
    const release = await holdRequests(page, TOTALS);
    try {
      await filterPanel(page).open('Category');
      await filterPanel(page).option('Education').click();
      await filterPanel(page).close();
      await expect(noMatches).toBeVisible();
      await expect(totals).toHaveCount(0);
    } finally {
      release();
    }
    await expect.poll(() => requests.totals.last()?.get('filter[categories][]')).toBe('EDUCATION');
    await expect(totals).toHaveCount(0);
    await expect(summary).toHaveCount(0);
  });
});

test('names the rows a total leaves out without an amount in the reporting currency, and keeps the note to the figures shown while a date filter’s totals load', async ({
  page,
  bankData,
}) => {
  const rows = history().map((candidate, index) =>
    [0, 9, 12].includes(index) ? {...candidate, currency: 'CHF', amount: '-30.00'} : candidate,
  );
  await bankData({accounts: [{transactions: rows}]});
  const requests = recordLedger(page);
  const list = transactionList(page);
  await page.clock.setFixedTime(TODAY);
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto(`/transactions?categories=${encodeURIComponent('["SHOPPING"]')}`);
  const allDates = 'In this view Spending €370.00 Income €0.00 Left over -€370.00 40 transactions';
  await expect
    .poll(() => visibleText(list.totals))
    .toBe(`${allDates} · 3 transactions aren't in EUR totals`);
  await expect(list.missingAmounts).toHaveAccessibleName("3 transactions aren't in EUR totals");

  const release = await holdRequests(page, TOTALS);
  try {
    await filterPanel(page).open('Dates');
    await filterPanel(page).choice('This month').click();
    await filterPanel(page).close();
    await expect.poll(() => requests.list.last()?.get('filter[date][from]')).toBe('2026-11-01');
    expect(requests.list.last()?.get('filter[date][to]')).toBe('2026-11-10');
    expect(requests.list.last()?.getAll('filter[categories][]')).toEqual(['SHOPPING']);
    await expect(list.rows).toHaveCount(2);
    await expect(list.rows).toContainText(['Example Shop 1', 'Example Shop 4']);
    await expect.poll(() => visibleText(list.totals)).toBe(`${allDates}`);
    await expect(list.missingAmounts).toHaveCount(0);
  } finally {
    release();
  }
  await expect
    .poll(() => visibleText(list.totals))
    .toBe(
      "In this view Spending €10.00 Income €0.00 Left over -€10.00 2 transactions · 1 transaction isn't in EUR totals",
    );
  expect(requests.totals.last()?.get('filter[date][from]')).toBe('2026-11-01');
  expect(requests.totals.last()?.get('filter[date][to]')).toBe('2026-11-10');
  expect(requests.totals.last()?.getAll('filter[categories][]')).toEqual(['SHOPPING']);
});

test('the note on the rows a total leaves out lists them under the other filters, and removing its chip lists them all again', async ({
  page,
  bankData,
}) => {
  const rows = history().map((candidate, index) =>
    [0, 9, 12].includes(index) ? {...candidate, currency: 'CHF', amount: '-30.00'} : candidate,
  );
  await bankData({accounts: [{transactions: rows}]});
  const requests = recordLedger(page);
  const list = transactionList(page);
  await page.clock.setFixedTime(TODAY);
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto(
    `/transactions?categories=${encodeURIComponent('["SHOPPING"]')}&date=${encodeURIComponent(JSON.stringify({from: '2026-11-01', to: '2026-11-10'}))}`,
  );
  await list.missingAmounts.click();

  await expect(page).toHaveURL(/baseAmount=MISSING/);
  expect(requests.list.last()?.getAll('filter[categories][]')).toEqual(['SHOPPING']);
  expect(requests.list.last()?.get('filter[baseAmount]')).toBe('MISSING');
  expect(requests.list.last()?.get('filter[date][from]')).toBe('2026-11-01');
  expect(requests.list.last()?.get('filter[date][to]')).toBe('2026-11-10');
  await expect(list.rows).toHaveCount(1);
  await expect(list.rows).toContainText('Example Shop 1');
  await expect(list.totalsCount).toHaveText('1 transaction');
  expect(requests.totals.last()?.get('filter[baseAmount]')).toBe('MISSING');
  expect(requests.totals.last()?.get('filter[date][from]')).toBe('2026-11-01');
  expect(requests.totals.last()?.get('filter[date][to]')).toBe('2026-11-10');
  expect(requests.totals.last()?.getAll('filter[categories][]')).toEqual(['SHOPPING']);
  await expect(list.missingAmounts).toHaveCount(0);
  await filterChip(page, 'Not in EUR totals').click();
  await expect(page).not.toHaveURL(/baseAmount/);
  await expect(list.totalsCount).toHaveText("2 transactions · 1 transaction isn't in EUR totals");
});

test('a later page that fails keeps the loaded rows and offers Try again at the end, which loads that page with no row twice or missed', async ({
  page,
  bankData,
}) => {
  await bankData({accounts: [{transactions: history()}]});
  const later = await failLaterPages(page, '**/bank-transactions?**', (params) => {
    const index = params.get('pagination[pageIndex]');
    return index && index !== '0' ? index : null;
  });
  const {rows, loadFailure} = transactionList(page);
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/transactions');
  await expect(rows).toHaveCount(50);
  await expect(async () => {
    await wheelPage(page.getByRole('main'), 3000);
    expect(later.pages).not.toEqual([]);
  }).toPass();
  const tryAgain = loadFailure.getByRole('button', {name: 'Try again'});
  await expect(tryAgain).toBeVisible();
  await expect(rows).toHaveCount(50);
  await wheelPage(page.getByRole('main'), -400);
  await wheelPage(page.getByRole('main'), 3000);
  expect(new Set(later.pages)).toEqual(new Set(['1']));
  expect(await countAfterToasts(page, page.getByText(/Too many requests/))).toBeLessThanOrEqual(1);

  later.failing = false;
  await tryAgain.click();
  await expect(rows).toHaveCount(100);
  await expect(loadFailure).toHaveCount(0);
  const titles = await rows
    .getByRole('checkbox')
    .evaluateAll((boxes) => boxes.map((box) => box.getAttribute('aria-label')));
  expect(new Set(titles).size).toBe(100);
});

test('a filter whose list fails after another list loaded keeps its failure and focus while Try again runs, then shows its rows', async ({
  page,
  bankData,
}) => {
  await bankData({accounts: [{transactions: history()}]});
  await openHistory(page);
  const {rows} = transactionList(page);
  let failing = true;
  await rateLimited(page, LIST, {when: () => failing});
  await filterPanel(page).open('Category');
  await filterPanel(page).option('Shopping').click();
  await filterPanel(page).close();
  const main = page.getByRole('main');
  const alert = main.getByRole('alert').filter({hasText: "Couldn't load transactions"});
  await expect(alert).toBeVisible();
  const sort = sortMenu(page);
  await sort.more.click();
  await expect(sort.item).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(sort.item).toBeHidden();

  failing = false;
  const release = await holdRequests(page, LIST);
  try {
    await main.getByRole('button', {name: 'Try again'}).press('Enter');
    await expect.poll(() => release.held.length).toBe(1);
    await expect(main.getByRole('button', {name: 'Trying again…'})).toBeFocused();
    await expect(alert).toBeVisible();
    await expect(rows).toHaveCount(0);
  } finally {
    release();
  }
  await expect(rows).toHaveCount(40);
  await expect(alert).toHaveCount(0);
});

test('when the totals fail to load, the list shows and the totals beside it say so', async ({
  page,
  bankData,
}) => {
  test.slow();
  await bankData({accounts: [{transactions: history()}]});
  let failed = 0;
  page.on('request', (request) => {
    if (TOTALS.test(request.url())) failed += 1;
  });
  await errorReply(page, TOTALS);
  const list = transactionList(page);
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/transactions');
  await expect(list.rows.first()).toBeVisible();
  await expect.poll(() => failed, {timeout: 15_000}).toBeGreaterThan(3);
  await expect(list.totals.getByRole('alert')).toContainText("Couldn't load the totals");
  await expect(list.totals).not.toContainText('€');
  await expect(list.totalsCount).toHaveCount(0);
  await expect(list.summary).toHaveCount(0);
  await expect(rowParts(list.rows.first()).open).toBeVisible();
});

for (const {width, isNoteUnderList, alertsBeside} of [
  {width: 320, isNoteUnderList: true, alertsBeside: 0},
  {width: 390, isNoteUnderList: true, alertsBeside: 0},
  {width: 1000, isNoteUnderList: false, alertsBeside: 1},
  {width: 1440, isNoteUnderList: false, alertsBeside: 1},
])
  test(`at ${width}px, with 100% and 150% text, a filter's totals load, fail and come on Try again without moving Categorize or a row, with a large payment on a later page and one left out of them`, async ({
    page,
    bankData,
  }) => {
    test.slow();
    await page.setViewportSize({width, height: 900});
    await bankData({
      accounts: [
        {
          transactions: [
            shopRow(0, '2026-11-09', {category: 'NEEDS_REVIEW', currency: 'CHF'}),
            ...Array.from({length: 49}, (_, index) =>
              shopRow(index + 1, '2026-11-08', {category: 'NEEDS_REVIEW', amount: '-2.00'}),
            ),
            shopRow(50, '2026-10-01', {category: 'NEEDS_REVIEW', amount: '-888888888888.10'}),
          ],
        },
      ],
    });
    await page.clock.setFixedTime(TODAY);
    const {rows, summary, categorize, totals, missingAmounts} = transactionList(page);
    const main = page.getByRole('main');
    const failure = page.getByRole('alert').filter({hasText: "Couldn't load the totals"});
    const places = () => Promise.all([categorize, rows.first()].map(boxOf));
    for (const size of ['100%', '150%']) {
      await setTextSize(page, size);
      let failing = true;
      await rateLimited(page, TOTALS, {when: () => failing});
      const firstAnswer = await holdRequests(page, TOTALS);
      await page.goto('/transactions?uncategorized=true');
      let loading;
      try {
        await expect(rows).toHaveCount(50);
        await expect(categorize).toBeVisible();
        await expect.poll(() => firstAnswer.held.length).toBeGreaterThan(0);
        loading = await places();
      } finally {
        firstAnswer();
      }
      await expect(failure).toBeVisible();
      await expect(failure).toHaveCount(1);
      await expect(totals.getByRole('alert')).toHaveCount(alertsBeside);
      await expect(totals.getByText('Spending')).toHaveCount(0);
      expect(layoutShifts(loading, await places())).toEqual([]);
      failing = false;
      const secondAnswer = await holdRequests(page, TOTALS);
      try {
        await main.getByRole('button', {name: 'Try again'}).click();
        await expect(main.getByRole('button', {name: 'Trying again…'})).toBeFocused();
        await expect(failure).toBeVisible();
        await expect(summary).toHaveCount(0);
        await expect(totals.getByText('€')).toHaveCount(0);
        expect(layoutShifts(loading, await places())).toEqual([]);
      } finally {
        secondAnswer();
      }
      await expect(summary).toContainText('888,888,888');
      await expect(failure).toHaveCount(0);
      expect(layoutShifts(loading, await places())).toEqual([]);
      const [note, last] = await Promise.all([missingAmounts, rows.last()].map(boxOf));
      expect(note.y >= last.y + last.height).toBe(isNoteUnderList);
      await page.unrouteAll();
    }
  });

test('at 320px with 150% text, review counts that fail to load say so in their line until Try again brings them, and no row moves', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 320, height: 844});
  await bankData({
    accounts: [{transactions: [shopRow(0, '2026-11-10', {category: 'NEEDS_REVIEW'})]}],
  });
  await page.clock.setFixedTime(TODAY);
  let failing = true;
  await rateLimited(page, REVIEW_COUNTS, {when: () => failing});
  const release = await holdRequests(page, REVIEW_COUNTS);
  await setTextSize(page, '150%');
  await page.goto('/transactions');
  const {rows} = transactionList(page);
  let loading;
  try {
    await expect(rows).toHaveCount(1);
    loading = await boxOf(rows.first());
  } finally {
    release();
  }
  const main = page.getByRole('main');
  const failure = main.getByRole('alert').filter({hasText: "Couldn't load what's uncategorized."});
  await expect(failure).toBeVisible();
  expect(layoutShifts(loading, await boxOf(rows.first()))).toEqual([]);
  failing = false;
  await main.getByRole('button', {name: 'Try again'}).click();
  await expect(main.getByRole('button', {name: '1 uncategorized', exact: true})).toBeVisible();
  await expect(failure).toHaveCount(0);
  expect(layoutShifts(loading, await boxOf(rows.first()))).toEqual([]);
});
