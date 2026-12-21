import type {Locator, Page} from '@playwright/test';
import type {TestBankDataRequest, TestBankDataResponse} from '@wisp/contracts';

import {
  HISTORY_TOTALS,
  SHOPPING_TOTALS,
  TODAY,
  history,
  shopRow,
} from '../../data/test-bank-data.data';
import {
  expect,
  filterPanel,
  rowParts,
  test,
  transactionDetails,
  transactionList,
  transactionRow,
} from '../../fixtures';
import {
  errorReply,
  expectFailedPageRetried,
  failLaterPages,
  holdRequests,
} from '../../utils/api-mocks';
import {boxOf, visibleText} from '../../utils/layout';
import {recordQueries} from '../../utils/requests';

const SAVINGS_IBAN = 'NL91ABNA0417164300';
const TOTALS = /\/bank-transactions\/totals(\?|$)/;
const DAY_TOTALS = /\/bank-transactions\/day-totals(\?|$)/;

test.use({timezoneId: 'Europe/Amsterdam'});

type BankData = (request: TestBankDataRequest) => Promise<TestBankDataResponse>;

const colourOf = (page: Page, className: string) =>
  page.evaluate((name) => {
    const probe = document.body.appendChild(document.createElement('span'));
    probe.className = name;
    const {color} = getComputedStyle(probe);
    probe.remove();
    return color;
  }, className);

const tileOf = (tile: Locator) =>
  tile.evaluate((element) => {
    const {color, borderTopColor, backgroundColor} = getComputedStyle(element);
    const alpha = (value: string) => value.match(/\/ ([\d.]+)\)$/)?.[1];
    return {color, border: alpha(borderTopColor), fill: alpha(backgroundColor)};
  });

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
    'Sunday 8 November',
    'Thursday 1 October',
    'Wednesday 31 December 2025',
  ]);
  const todayList = list.day('Today').getByRole('list');
  await expect(todayList).toHaveCSS('border-top-width', '0px');
  await expect(todayList).toHaveCSS('border-top-left-radius', '0px');
  await expect(list.dayTotals).toHaveText([
    'Day total -€30.00',
    'Day total -€10.00',
    'Day total -€20.00 · +€25.00',
    'Day total -€400.00',
    'Day total -€20.00',
  ]);
  expect(requests.dayTotals.last()?.get('filter[date][from]')).toBe('2025-12-31');
  expect(requests.dayTotals.last()?.get('filter[date][to]')).toBe('2026-11-10');
  await expect
    .poll(() => visibleText(list.totals))
    .toBe('All dates 120 transactions Spent €1,180.00 Income +€25.00 Net -€1,155.00');
  const colorOf = (locator: Locator) =>
    locator.evaluate((element) => getComputedStyle(element).color);
  const income = await colorOf(list.totals.getByText('+€25.00', {exact: true}));
  const sundayIn = list.dayTotals.nth(2).getByText('+€25.00', {exact: true});
  expect(await colorOf(sundayIn)).toBe(income);
  expect(await colorOf(list.dayTotals.first())).not.toBe(income);
});

test('marks each row’s category: a coloured mark and tile, grey for an own transfer and one with no category, and a warning for one that needs review', async ({
  page,
  bankData,
}) => {
  const {row} = await groupedHistory(page, bankData);
  const grey = await colourOf(page, 'text-muted-foreground');
  const shopping = await colourOf(page, 'text-category-shopping');
  await expect(row(0).line).toHaveText('Shopping');
  await expect(row(0).categoryMark.locator('svg')).toBeVisible();
  await expect(row(0).categoryMark).toHaveCSS('color', shopping);
  await expect(row(0).categoryMark).toHaveCSS('border-top-width', '0px');
  await expect(row(0).categoryMark).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  for (const [index, label] of [
    [2, 'Own transfer'],
    [3, 'Uncategorized'],
  ] as const) {
    await expect(row(index).line).toHaveText(label);
    await expect(row(index).categoryMark.locator('svg')).toBeVisible();
    await expect(row(index).categoryMark).toHaveCSS('color', grey);
    expect(await tileOf(row(index).tile), label).toEqual({color: grey, border: '0.3', fill: '0.1'});
  }
  expect(await tileOf(row(0).tile)).toEqual({color: shopping, border: '0.3', fill: '0.1'});
  await expect(row(1).line).toHaveText('Uncategorized');
  await expect(row(1).categoryMark.locator('svg.lucide-circle-alert')).toBeVisible();
  await expect(row(1).categoryMark).toHaveCSS('color', await colourOf(page, 'text-warning'));
  await expect(row(1).categoryMark).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  expect((await boxOf(row(1).categoryMark)).width).toBe((await boxOf(row(0).categoryMark)).width);
});

test('loads fifty more at a time down to the oldest day, with a pending payment under today and a payment under the day it was paid', async ({
  page,
  bankData,
}) => {
  const {requests, list} = await groupedHistory(page, bankData);
  await list.loadMore.click();
  await expect(list.rows).toHaveCount(100);
  expect(requests.list.last()?.get('pagination[pageIndex]')).toBe('1');
  expect(requests.list.last()?.get('pagination[pageSize]')).toBe('50');
  await list.loadMore.click();
  await expect(list.rows).toHaveCount(120);
  await expect(list.loadMore).toBeHidden();
  await expect.poll(() => requests.dayTotals.last()?.get('filter[date][from]')).toBe('2025-06-01');
  const june = list.day('Sunday 1 June 2025');
  await expect(june).toHaveCount(1);
  await expect(june.getByRole('paragraph').filter({hasText: /^Day total /})).toHaveText(
    'Day total -€700.00',
  );
  await expect(list.day('Today')).toHaveCount(1);
  await expect(list.day('Today').getByRole('listitem')).toHaveCount(3);
  await expect(transactionRow(list.day('Today'), 'Example Pending').root).toBeVisible();
  await expect(
    transactionRow(list.day('Sunday 8 November'), 'Example Paid Sunday').root,
  ).toBeVisible();
});

test('a row from a later page opens its details', async ({page, bankData}) => {
  const {list, row} = await groupedHistory(page, bankData);
  await list.loadMore.click();
  await list.loadMore.click();
  const release = await holdRequests(page, /\/bank-transactions\/[\da-f-]{36}$/);
  try {
    await row(110).open.click();
    await expect(transactionDetails(page).heading('Example Shop 111')).toBeVisible();
  } finally {
    release();
  }
});

test('Largest in first sorts a fully loaded list without day headings, from its first fifty rows', async ({
  page,
  bankData,
}) => {
  const {list} = await groupedHistory(page, bankData);
  await list.loadMore.click();
  await list.loadMore.click();
  await expect(list.rows).toHaveCount(120);
  await filterPanel(page).open('Newest first', 'Sort by');
  await page.getByRole('radio', {name: 'Largest in first'}).click();
  await filterPanel(page).close();
  await expect(list.dayHeadings).toHaveCount(0);
  await expect(list.sorted).toBeVisible();
  await expect(list.rows.first()).toContainText('Example Shop 6');
  await expect(list.rows.first()).toContainText('8 Nov');
  await expect(list.rows).toHaveCount(50);
});

test.describe('west of UTC', () => {
  test.use({timezoneId: 'America/New_York'});

  test('the summary line keeps its figures until both the filtered list and its totals arrive', async ({
    page,
    bankData,
  }) => {
    await bankData({accounts: [{transactions: history()}]});
    const requests = recordLedger(page);
    await openHistory(page);
    const {totals, rows} = transactionList(page);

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
    await filterPanel(page).open('Categories');
    await page.getByRole('option', {name: 'Shopping', exact: true}).click();
    await page.keyboard.press('Escape');
    await expect(filterPanel(page).root).toBeHidden();
    try {
      await expect.poll(() => requests.list.last()?.get('filter[categories][]')).toBe('SHOPPING');
      await expect(rows.nth(1)).toContainText('Example Shop 4');
      expect(await visibleText(totals)).toBe(HISTORY_TOTALS);
    } finally {
      release();
    }
    await expect.poll(() => visibleText(totals)).toBe(SHOPPING_TOTALS);
    expect(await page.evaluate(() => Reflect.get(window, 'totalsLines') as string[])).toEqual([
      HISTORY_TOTALS,
      SHOPPING_TOTALS,
    ]);
    expect(requests.totals.last()?.get('filter[categories][]')).toBe('SHOPPING');
  });

  test("a day header shows only its own filter's total, none while it loads", async ({
    page,
    bankData,
  }) => {
    await bankData({accounts: [{transactions: history()}]});
    const requests = recordLedger(page);
    const list = transactionList(page);
    await page.clock.setFixedTime(TODAY);
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto(`/transactions?categories=${encodeURIComponent('["SHOPPING"]')}`);
    await expect.poll(() => visibleText(list.totals)).toBe(SHOPPING_TOTALS);
    const release = await holdRequests(page, DAY_TOTALS);
    await filterPanel(page).open('Categories');
    await page.getByRole('option', {name: 'Groceries', exact: true}).click();
    await page.keyboard.press('Escape');
    try {
      await expect
        .poll(() => requests.list.last()?.getAll('filter[categories][]'))
        .toEqual(['SHOPPING', 'GROCERIES']);
      await expect(list.rows).toHaveCount(50);
      await expect(list.day('Today')).toBeVisible();
      await expect(list.dayTotals).toHaveCount(0);
    } finally {
      release();
    }
    await expect(
      list
        .day('Today')
        .getByRole('paragraph')
        .filter({hasText: /^Day total/}),
    ).toHaveText('Day total -€10.00');
    await page.getByRole('button', {name: 'Remove filter: Shopping, Groceries'}).click();
    await expect.poll(() => visibleText(list.totals)).toBe(HISTORY_TOTALS);
  });

  test('picking This month keeps the summary line’s figures until its own totals arrive, then sums the month', async ({
    page,
    bankData,
  }) => {
    await bankData({accounts: [{transactions: history()}]});
    const requests = recordLedger(page);
    await openHistory(page);
    const {totals, rows} = transactionList(page);
    const release = await holdRequests(page, TOTALS);
    try {
      const datePanel = await filterPanel(page).open('Date');
      await datePanel.getByRole('radio', {name: 'This month', exact: true}).click();
      await page.keyboard.press('Escape');
      await expect.poll(() => requests.list.last()?.get('filter[date][from]')).toBe('2026-11-01');
      expect(requests.list.last()?.get('filter[date][to]')).toBe('2026-11-10');
      await expect(rows).toHaveCount(6);
      for (const n of [1, 2, 3, 4, 5, 6])
        await expect(transactionRow(page, `Example Shop ${n}`).root).toBeVisible();
      expect(await visibleText(totals)).toBe(HISTORY_TOTALS);
    } finally {
      release();
    }
    await expect.poll(() => visibleText(totals)).toMatch(/^This month 6 transactions Spent /);
    expect(requests.totals.last()?.get('filter[date][from]')).toBe('2026-11-01');
    expect(requests.totals.last()?.get('filter[date][to]')).toBe('2026-11-10');
  });

  test('an Until date link sums the days up to it, newest first', async ({page, bankData}) => {
    await bankData({accounts: [{transactions: history()}]});
    const requests = recordLedger(page);
    await openWithDate(page, {to: '2026-11-09'});
    const {totals, rows} = transactionList(page);
    await expect
      .poll(() => visibleText(totals))
      .toMatch(/^Until 9 Nov 2026 118 transactions Spent /);
    expect(requests.totals.last()?.get('filter[date][to]')).toBe('2026-11-09');
    expect(requests.totals.last()?.has('filter[date][from]')).toBe(false);
    expect(requests.list.last()?.get('filter[date][to]')).toBe('2026-11-09');
    expect(requests.list.last()?.has('filter[date][from]')).toBe(false);
    for (const [index, names] of ['34', '34', '56', '56'].entries())
      await expect(rows.nth(index).getByRole('checkbox')).toHaveAccessibleName(
        new RegExp(`^Select Example Shop [${names}]$`),
      );
  });

  test('a one-day date link, as a day or a time, sums that day under its chip', async ({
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
      await expect.poll(() => visibleText(totals)).toMatch(/^9 Nov 2026 2 transactions Spent /);
      await expect(page.getByRole('button', {name: 'Remove filter: 9 Nov 2026'})).toBeVisible();
      await expect.poll(() => requests.totals.last()?.get('filter[date][from]')).toBe('2026-11-09');
      expect(requests.list.last()?.get('filter[date][from]')).toBe('2026-11-09');
      expect(requests.list.last()?.get('filter[date][to]')).toBe('2026-11-09');
      expect(requests.totals.last()?.get('filter[date][to]')).toBe('2026-11-09');
      await expect(rows).toHaveCount(2);
      for (const n of [3, 4])
        await expect(transactionRow(page, `Example Shop ${n}`).root).toBeVisible();
    }
  });

  test('removing the Until chip sums all dates again in the same summary line', async ({
    page,
    bankData,
  }) => {
    await bankData({accounts: [{transactions: history()}]});
    await openWithDate(page, {to: '2026-11-10'});
    const {totals} = transactionList(page);
    await expect
      .poll(() => visibleText(totals))
      .toBe(HISTORY_TOTALS.replace('All dates', 'Until 10 Nov 2026'));
    const sameFigures = await totals.elementHandle();
    await page.getByRole('button', {name: 'Remove filter: Until 10 Nov 2026'}).click();
    await expect.poll(() => visibleText(totals)).toBe(HISTORY_TOTALS);
    expect(await sameFigures.evaluate((line) => line.isConnected)).toBe(true);
  });

  test('a filter that matches nothing shows no summary line', async ({page, bankData}) => {
    await bankData({accounts: [{transactions: history()}]});
    const requests = recordLedger(page);
    await openHistory(page);
    const {totalsFigures} = transactionList(page);
    const release = await holdRequests(page, TOTALS);
    try {
      await filterPanel(page).open('Categories');
      await page.getByRole('option', {name: 'Education', exact: true}).click();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('heading', {name: 'No matching transactions'})).toBeVisible();
      await expect(totalsFigures).toHaveCount(0);
    } finally {
      release();
    }
    await expect.poll(() => requests.totals.last()?.get('filter[categories][]')).toBe('EDUCATION');
    await expect(totalsFigures).toHaveCount(0);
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
  const allDates = 'All dates 40 transactions Spent €370.00 Income €0.00 Net -€370.00';
  await expect
    .poll(() => visibleText(list.totals))
    .toBe(`${allDates} 3 transactions aren't included in EUR totals`);
  await expect(list.missingAmounts).toHaveAccessibleName(
    "3 transactions aren't included in EUR totals",
  );

  const release = await holdRequests(page, TOTALS);
  try {
    const datePanel = await filterPanel(page).open('Date');
    await datePanel.getByRole('radio', {name: 'This month', exact: true}).click();
    await page.keyboard.press('Escape');
    await expect.poll(() => requests.list.last()?.get('filter[date][from]')).toBe('2026-11-01');
    expect(requests.list.last()?.get('filter[date][to]')).toBe('2026-11-10');
    expect(requests.list.last()?.getAll('filter[categories][]')).toEqual(['SHOPPING']);
    await expect(list.rows).toHaveCount(2);
    await expect(list.rows).toContainText(['Example Shop 1', 'Example Shop 4']);
    await expect.poll(() => visibleText(list.totals)).toBe(allDates);
    await expect(list.missingAmounts).toHaveCount(0);
  } finally {
    release();
  }
  await expect
    .poll(() => visibleText(list.totals))
    .toBe(
      "This month 2 transactions Spent €10.00 Income €0.00 Net -€10.00 1 transaction isn't included in EUR totals",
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
  await expect(list.totalsFigures.first()).toHaveText('1 transaction');
  expect(requests.totals.last()?.get('filter[baseAmount]')).toBe('MISSING');
  expect(requests.totals.last()?.get('filter[date][from]')).toBe('2026-11-01');
  expect(requests.totals.last()?.get('filter[date][to]')).toBe('2026-11-10');
  expect(requests.totals.last()?.getAll('filter[categories][]')).toEqual(['SHOPPING']);
  await expect(list.missingAmounts).toHaveCount(0);
  await page.getByRole('button', {name: 'Remove filter: Not in EUR totals'}).click();
  await expect(page).not.toHaveURL(/baseAmount/);
  await expect(list.totalsFigures.first()).toHaveText('2 transactions');
});

test('a later page that fails keeps the loaded rows and tries that page again', async ({
  page,
  bankData,
}) => {
  await bankData({accounts: [{transactions: history()}]});
  const later = await failLaterPages(page, '**/bank-transactions?**', (params) => {
    const index = params.get('pagination[pageIndex]');
    return index && index !== '0' ? index : null;
  });
  await page.goto('/transactions');
  await expectFailedPageRetried(page.getByRole('main'), transactionList(page).rows, later, {
    loaded: 50,
    after: 100,
  });
});

test('when the totals fail to load, the list shows without its totals footer', async ({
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
  await page.goto('/transactions');
  await expect(list.rows.first()).toBeVisible();
  await expect(list.totals).toBeVisible();
  await expect(list.totals).toHaveCount(0, {timeout: 15_000});
  expect(failed).toBeGreaterThan(1);
  await expect(rowParts(list.rows.first()).open).toBeVisible();
});
