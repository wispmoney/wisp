import type {Locator, Page} from '@playwright/test';
import type {TestBankDataRequest, TestBankTransactionInput} from '@wisp/contracts';

import {
  BURGER,
  BURGER_NL,
  BURGER_ONLINE,
  MERCHANTS_NOW,
  burgerPayment,
  burgerYear,
  fetchedToday,
} from '../../data/merchant-bank-data.data';
import {
  expect,
  merchantDetails,
  merchantPanel,
  test,
  transactionDetails,
  transactionList,
} from '../../fixtures';
import {failLaterPages, fulfillError, holdRequests} from '../../utils/api-mocks';
import {
  animationsSettled,
  atLargeText,
  atUsualText,
  boxOf,
  expectNoHorizontalOverflow,
  expectOnLineOf,
  gapBetween,
  isInScroller,
  layoutShifts,
} from '../../utils/layout';
import {themeColour} from '../../utils/panel-chart';
import {countAfterToasts, toasts} from '../../utils/toasts';
import {filterChip} from '../../utils/transaction-filters';
import {merchantIdOf} from '../../utils/trends';
import {wheelTo} from '../../utils/upcoming';

test.use({timezoneId: 'Europe/Amsterdam', serviceWorkers: 'block'});

const UNKNOWN_MERCHANT = `k_${'2'.repeat(32)}`;
const MERCHANT = /\/merchants\/(?!ranking)[^/?]+$/;

test.beforeEach(async ({page}) => {
  await page.clock.setFixedTime(MERCHANTS_NOW);
});

test('a later page of a merchant’s transactions that fails keeps the listed ones and tries that page again', async ({
  page,
  bankData,
}) => {
  const {bankAccounts} = await bankData(
    fetchedToday(
      Array.from({length: 25}, (_, index) =>
        burgerPayment(`2026-10-${String(25 - index).padStart(2, '0')}`, '-8.00'),
      ),
    ),
  );
  const merchant = await merchantIdOf(page, BURGER);
  const later = await failLaterPages(page, '**/bank-transactions?**', (params) => {
    const index = params.get('pagination[pageIndex]');
    return params.has('filter[merchantGroup]') && index && index !== '0' ? index : null;
  });
  await page.goto(`/trends/categories/EATING_OUT?merchant=${merchant}`);
  const {root, all, items, ids} = merchantPanel(page);
  const newest = bankAccounts[0].transactionIds;
  await expect(all).toHaveText('All 25');
  const tryAgain = root.getByRole('button', {name: 'Try again'});
  await wheelTo(root, tryAgain, 600);
  await expect(
    root.getByText(/^Couldn't load more transactions\. Too many requests/),
  ).toBeVisible();
  await expect(items).toHaveCount(10);
  expect(await countAfterToasts(page, toasts(page))).toBe(0);

  later.failing = false;
  await tryAgain.click();
  await wheelTo(root, items.nth(24), 600);
  expect(await ids()).toEqual(newest);
});

test('a transaction that moves onto the next page while paging is listed once', async ({
  page,
  bankData,
}) => {
  const {bankAccounts} = await bankData(
    fetchedToday(
      Array.from({length: 25}, (_, index) =>
        burgerPayment(`2026-10-${String(25 - index).padStart(2, '0')}`, '-8.00'),
      ),
    ),
  );
  const merchant = await merchantIdOf(page, BURGER);
  const release = await holdRequests(page, '**/bank-transactions?**', {
    when: (request) => {
      const params = new URL(request.url()).searchParams;
      return params.has('filter[merchantGroup]') && params.get('pagination[pageIndex]') === '1';
    },
  });
  await page.goto(`/trends/categories/EATING_OUT?merchant=${merchant}`);
  const {root, all, items, ids} = merchantPanel(page);
  try {
    await expect(all).toHaveText('All 25');
    await expect(items).toHaveCount(10);
    await bankData(fetchedToday([burgerPayment('2026-10-26', '-8.00')]));
  } finally {
    release();
  }
  await wheelTo(root, items.nth(24), 600);
  expect(await ids()).toEqual(bankAccounts[0].transactionIds);
});

async function openBurger(page: Page) {
  const merchant = await merchantIdOf(page, BURGER);
  const periods: URLSearchParams[] = [];
  const listed: URLSearchParams[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname.endsWith(`/merchants/${merchant}/periods`)) periods.push(url.searchParams);
    if (url.pathname.endsWith('/bank-transactions')) listed.push(url.searchParams);
  });
  await page.goto(`/trends/categories/EATING_OUT?merchant=${merchant}`);
  return {merchant, periods, listed, details: merchantPanel(page)};
}

test.describe('a merchant opened from its category on a phone', () => {
  test.use({viewport: {width: 375, height: 812}});

  test.beforeEach(async ({bankData}) => {
    await bankData(fetchedToday(burgerYear()));
  });

  test('leads with the name and total, then facts, folded statement names, periods and transactions', async ({
    page,
  }) => {
    const {details} = await openBurger(page);
    const name = details.name(BURGER);
    await expect(name).toBeVisible();
    await expect(details.total).toHaveText('€90.40');
    await expect(details.caption).toHaveText('Spent across 9 payments since Oct 2025');
    await expect(details.identity).toContainText('All accounts and categories, all time');
    await expect(details.facts).toHaveText([
      'Average€11.16',
      'How oftenAbout monthly',
      'First payment20 Oct 2025',
      'Latest payment14 Oct 2026',
      'Refunded€10.00',
      'Not in totals2 transactions, not counted yet',
    ]);
    await animationsSettled(details.root);
    const tops = await Promise.all(
      [
        name,
        details.total,
        details.caption,
        details.factLabels.first(),
        details.foldNames,
        details.overTime,
        details.transactions,
      ].map(async (part) => (await boxOf(part)).y),
    );
    expect(tops).toEqual([...tops].sort((a, b) => a - b));
    await expect(details.names).toHaveCount(0);

    await details.foldNames.click();
    await expect(details.foldNames).toHaveText('2 names on your statements');
    await expect(details.names).toHaveCount(2);
    await expect(details.names.first()).toContainText(/^.+7 transactions\s· last .+€72\.40$/);
    await expectNoHorizontalOverflow(page);
  });

  test('its chart puts the month the mouse points at in the total, and a pressed one until something else is pressed, and Back from that month’s transactions returns to it', async ({
    page,
  }) => {
    const {details, merchant} = await openBurger(page);
    const {bars, reading} = details;
    await expect(bars).toHaveCount(12);
    await expect(reading).toHaveText(/^October 2026, so far\s*€30\.40$/);
    await wheelTo(details.root, details.showTransactions, 200);
    const place = await boxOf(details.chart);
    const {x, y} = await boxOf(bars.nth(9));
    await page.mouse.move(x + 1, y + 1);
    await expect(details.total).toHaveText('€40.00');
    await details.openTable.hover();
    await expect(details.total).toHaveText('€90.40');
    await pressBar(details, 9);
    await expect(details.total).toHaveText('€40.00');
    await expect(details.caption).toHaveText('Spent · August 2026');
    await expect(
      details.identity.getByText('All accounts and categories', {exact: true}),
    ).toBeVisible();
    await expect(reading).toHaveText(/^August 2026\s*€40\.00$/);
    expect(layoutShifts(place, await boxOf(details.chart))).toEqual([]);
    await details.overTime.getByRole('heading', {name: 'Over time'}).click();
    await expect(details.total).toHaveText('€90.40');
    expect(layoutShifts(place, await boxOf(details.chart))).toEqual([]);

    await pressBar(details, 9);
    const pressed = await boxOf(details.showTransactions);
    await details.showTransactions.click();
    await expect(page).toHaveURL(new RegExp(`/transactions\\?.*merchantGroup=${merchant}`));
    await expect(transactionList(page).rows).toHaveCount(5);
    await page.goBack();
    await expect(details.showTransactions).toBeFocused();
    await expect(reading).toHaveText(/^August 2026\s*€40\.00$/);
    await expect(details.total).toHaveText('€40.00');
    await animationsSettled(details.root);
    expect((await boxOf(details.showTransactions)).y).toBeCloseTo(pressed.y, 0);
  });

  test('its months open as a table with the transactions of each, and Escape returns to the merchant', async ({
    page,
  }) => {
    const {details} = await openBurger(page);
    await expectOnLineOf(
      details.overTime.getByRole('heading', {name: 'Over time'}),
      details.openTable,
    );
    await details.chart.press('ArrowLeft');
    await details.chart.press('ArrowLeft');
    await expect(details.reading).toHaveText(/^August 2026\s*€40\.00$/);
    await page.keyboard.press('Tab');
    await expect(details.showTransactions).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(details.chart).toBeFocused();
    for (const passed of [details.interval('Month'), details.openTable]) {
      await page.keyboard.press('Shift+Tab');
      await expect(passed).toBeFocused();
    }
    await expect(details.reading).toHaveText(/^August 2026\s*€40\.00$/);
    await page.keyboard.press('Enter');
    await expect(details.table.getByRole('columnheader')).toHaveText([
      'Month',
      'Spent',
      'Transactions',
    ]);
    await expect(details.table.getByRole('row', {name: /^August 2026/})).toHaveText(/€40\.00\s*5$/);
    await animationsSettled(details.root);
    for (const viewport of [page.viewportSize()!, {width: 390, height: 844}]) {
      await page.setViewportSize(viewport);
      const august = details.table.getByRole('row', {name: /^August 2026/});
      await expect
        .poll(async () => {
          const [name, spent] = await Promise.all([
            boxOf(august.getByRole('rowheader')),
            boxOf(august.getByRole('cell').first()),
          ]);
          return Math.abs(name.y - spent.y);
        })
        .toBeLessThan(4);
    }
    await expect(details.table.getByRole('row')).toHaveCount(13);
    await page.keyboard.press('Escape');
    await expect(details.table).toHaveCount(0);
    await expect(details.openTable).toBeFocused();
    await expect(details.reading).toHaveText(/^August 2026\s*€40\.00$/);
    await expect(details.kind).toBeVisible();
    await expect(details.name(BURGER)).toBeVisible();
  });

  test('its chart shows ten years and thirteen weeks, with its line above and its link under the chart in one place', async ({
    page,
  }) => {
    const {details, periods} = await openBurger(page);
    const places = async () => {
      const tab = await boxOf(details.interval('Week'));
      const [chart, link] = await Promise.all([details.chart, details.showTransactions].map(boxOf));
      return {chart: chart.y - tab.y, end: chart.y + chart.height - tab.y, link: link.y - tab.y};
    };
    const months = await places();
    expect(months.link).toBeGreaterThan(months.end);
    await details.interval('Year').click();
    await expect(details.reading).toHaveText(/^2026, so far\s*€70\.40$/);
    await details.chart.press('Home');
    await expect(details.reading).toHaveText(/^2025\s*€20\.00\s*some days missing$/);
    expect(await places()).toEqual(months);
    await details.interval('Week').click();
    await expect(details.reading).toHaveText(/^12 – 18 Oct, so far\s*€18\.00$/);
    await details.chart.press('Home');
    await expect(details.reading).toHaveText(/^20 – 26 Jul\s*€0\.00$/);
    expect(await places()).toEqual(months);
    await expectNoHorizontalOverflow(page);
    expect(
      periods.some(
        (params) => params.get('interval') === 'year' && params.get('to') === '2026-10-18',
      ),
    ).toBe(true);
  });

  test('lists its transactions newest first, and scrolls the sheet to the last one', async ({
    page,
  }) => {
    const {details, listed, merchant} = await openBurger(page);
    await expect(details.all).toHaveText('All 12');
    const {rows} = details;
    await expect(rows.first()).toContainText('14 Oct');
    await expect(rows.first()).toHaveAccessibleName(/, pending /);
    await expect(rows.nth(1)).toContainText('12 Oct');
    await expect(rows.nth(1)).toHaveAccessibleName(/^(?!.*pending)/);
    expect(listed.some((params) => params.get('filter[merchantGroup]') === merchant)).toBe(true);
    await expectNoHorizontalOverflow(page);
    expect(await isInScroller(rows.last())).toBe(false);
    await wheelTo(details.root, rows.nth(11));
    await expect(rows).toHaveCount(12);
  });

  test('opens all its transactions in Transactions under a filter chip', async ({page}) => {
    const {details, merchant} = await openBurger(page);
    await details.all.click();
    await expect(page).toHaveURL(new RegExp(`/transactions\\?merchantGroup=${merchant}`));
    await expect(filterChip(page, BURGER)).toBeVisible();
  });
});

async function pressBar({chart, bars}: ReturnType<typeof merchantPanel>, at: number) {
  const box = await boxOf(bars.nth(at));
  const area = await boxOf(chart);
  await chart.click({position: {x: box.x + box.width / 2 - area.x, y: area.height / 2}});
}

const LEFT_OUT = {leftOutOfTotals: true};
const UNCONVERTED = {currency: 'CHF'};

for (const {what, overrides} of [
  {what: 'left out of totals', overrides: [LEFT_OUT, LEFT_OUT, LEFT_OUT]},
  {
    what: 'without a converted amount',
    overrides: [UNCONVERTED, UNCONVERTED, UNCONVERTED],
  },
  {
    what: 'left out of totals or without a converted amount',
    overrides: [LEFT_OUT, UNCONVERTED, UNCONVERTED],
  },
])
  test(`a merchant whose every payment is ${what} leads with how many there are, without an amount or a chart`, async ({
    page,
    bankData,
  }) => {
    await bankData(
      fetchedToday([
        burgerPayment('2026-10-12', '-20.00', BURGER_NL, overrides[0]),
        burgerPayment('2026-09-20', '5.00', BURGER_NL, overrides[1]),
        burgerPayment('2026-08-14', '-15.00', BURGER_ONLINE, overrides[2]),
      ]),
    );
    const {details} = await openBurger(page);
    await expect(details.total).toHaveText('3 transactions');
    await expect(details.caption).toHaveText('Not in totals · since Aug 2026');
    await expect(details.all).toHaveText('All 3');
    await expect(details.facts).toHaveCount(0);
    await expect(details.overTime).toHaveCount(0);
    await details.foldNames.click();
    await expect(details.names).toHaveText([
      `${BURGER_NL}2 transactions · last 12 Oct`,
      `${BURGER_ONLINE}1 transaction · last 14 Aug`,
    ]);
  });

test('a total of counted payments counts and dates from the counted ones, past others not converted', async ({
  page,
  bankData,
}) => {
  await bankData(
    fetchedToday([
      burgerPayment('2026-10-14', '-15.00', BURGER_NL, UNCONVERTED),
      burgerPayment('2026-10-05', '-8.00'),
      burgerPayment('2026-10-01', '-8.00'),
      burgerPayment('2026-09-14', '-15.00', BURGER_NL, UNCONVERTED),
      burgerPayment('2026-08-14', '-15.00', BURGER_NL, LEFT_OUT),
    ]),
  );
  const {details} = await openBurger(page);
  await expect(details.total).toHaveText('€16.00');
  await expect(details.caption).toHaveText('Spent across 2 payments since Oct 2026');
  await expect(details.facts).toHaveText([
    'Average€8.00',
    'First payment1 Oct 2026',
    'Latest payment5 Oct 2026',
    'Not in totals3 transactions',
  ]);
});

const pay = (bookingDate: string, amount: string, overrides = {}) =>
  burgerPayment(bookingDate, amount, BURGER_NL, {category: 'INCOME', ...overrides});
const withHidden = (
  shown: TestBankTransactionInput[],
  hidden: TestBankTransactionInput[],
): TestBankDataRequest => {
  const {accounts, ...data} = fetchedToday(shown);
  return {...data, accounts: [...accounts, {...accounts[0], hidden: true, transactions: hidden}]};
};

for (const {what, data, count, since, facts, chart} of [
  {
    what: 'whose every payment counts',
    data: fetchedToday([pay('2026-10-05', '60.00'), pay('2026-09-05', '40.00')]),
    count: '2 transactions',
    since: 'since Sep 2026',
    facts: ['First received5 Sep 2026', 'Last received5 Oct 2026'],
    chart: 0,
  },
  {
    what: 'with payments left out of totals',
    data: fetchedToday([
      pay('2026-10-05', '100.00'),
      pay('2026-10-12', '50.00', LEFT_OUT),
      pay('2026-09-05', '50.00', LEFT_OUT),
    ]),
    count: '1 transaction',
    since: 'since Oct 2026',
    facts: ['Received on5 Oct 2026', 'Not in totals2 transactions'],
    chart: 1,
  },
  {
    what: 'the owner pays from a hidden account',
    data: withHidden([pay('2026-10-05', '100.00')], [burgerPayment('2026-09-05', '-50.00')]),
    count: '1 transaction',
    since: 'since Oct 2026',
    facts: ['Received on5 Oct 2026', 'Not in totals1 transaction'],
    chart: 0,
  },
])
  test(`a merchant that pays the owner, ${what}, totals the counted payments and counts the others`, async ({
    page,
    bankData,
  }) => {
    await bankData(data);
    const {details} = await openBurger(page);
    await expect(details.total).toHaveText('+€100.00');
    await expect(details.caption).toHaveText(`Received across ${count} ${since}`);
    await expect(details.facts).toHaveText(facts);
    await expect(details.overTime).toHaveCount(chart);
  });

for (const {what, account, overrides, excluded} of [
  {
    what: 'on a hidden account',
    account: withHidden,
    overrides: {},
    excluded: '2 transactions',
  },
  {
    what: 'without a converted amount',
    account: (shown: TestBankTransactionInput[], others: TestBankTransactionInput[]) =>
      fetchedToday([...shown, ...others]),
    overrides: UNCONVERTED,
    excluded: '2 transactions, not counted yet',
  },
])
  test(`a merchant with a counted refund and every payment ${what} leads with the money back, without a chart`, async ({
    page,
    bankData,
  }) => {
    await bankData(
      account(
        [burgerPayment('2026-10-14', '12.00')],
        [
          burgerPayment('2026-10-12', '-20.00', BURGER_ONLINE, overrides),
          burgerPayment('2026-09-14', '-15.00', BURGER_ONLINE, overrides),
        ],
      ),
    );
    const {details} = await openBurger(page);
    await expect(details.total).toHaveText('+€12.00');
    await expect(details.figure).toHaveCSS('color', await themeColour(page, 'positive'));
    await expect(details.caption).toHaveText('Refunded since Oct 2026');
    await expect(details.facts).toHaveText([`Not in totals${excluded}`]);
    await expect(details.all).toHaveText('All 3');
    await expect(details.overTime).toHaveCount(0);
    await details.foldNames.click();
    await expect(details.names).toHaveText([
      `${BURGER_ONLINE}2 transactions · last 12 Oct`,
      `${BURGER_NL}1 transaction · last 14 Oct+€12.00`,
    ]);
  });

const lastPaidIn = (year: number) =>
  fetchedToday(
    [`${year}-08-10`, `${year}-07-10`, `${year}-06-10`].map((day) => burgerPayment(day, '-8.00')),
  );

for (const {width, weeks} of [
  {width: 370, weeks: 13},
  {width: 1480, weeks: 26},
])
  for (const {where, open} of [
    {where: 'its details', open: async (page: Page) => (await openBurger(page)).details},
    {
      where: 'a transaction’s details',
      open: async (page: Page, transactionId: string) => {
        await page.goto(`/transactions?transactionId=${transactionId}`);
        const {root, merchant} = transactionDetails(page);
        await merchant.click();
        return merchantDetails(root);
      },
    },
  ])
    test(`at ${width}px, a merchant last paid two years ago opens on its years in ${where}, and weeks or months without transactions say so in words alone, with the tabs still`, async ({
      page,
      bankData,
    }) => {
      await page.setViewportSize({width, height: 812});
      const {bankAccounts} = await bankData(lastPaidIn(2024));
      const details = await open(page, bankAccounts[0].transactionIds[0]);
      const {overTime, interval, chart, reading, transactions, items, root} = details;
      await expect(interval('Year')).toHaveAttribute('aria-selected', 'true');
      await expect(chart).toBeVisible();
      await expect(items).toHaveCount(3);
      await wheelTo(root, items.last());
      const place = await boxOf(interval('Year'));
      const step = overTime.getByRole('button', {name: 'Show by year'});
      for (const {name, title} of [
        {name: 'Week', title: `No transactions in the last ${weeks} weeks`},
        {name: 'Month', title: 'No transactions in the last 12 months'},
      ] as const) {
        await interval(name).click();
        await expect(overTime.getByText(title)).toBeVisible();
        await expect(interval(name)).toHaveAttribute('aria-selected', 'true');
        await expect(chart).toHaveCount(0);
        expect.soft(await gapBetween(step, transactions), name).toBeLessThan(60);
        expect.soft((await boxOf(interval('Year'))).y, name).toBeCloseTo(place.y, 0);
      }
      await step.click();
      await chart.press('Home');
      await expect(reading).toHaveText(/^2024\s*€24\.00\s*some days missing$/);
      expect((await boxOf(interval('Year'))).y).toBeCloseTo(place.y, 0);
    });

for (const {what, latest} of [
  {
    what: 'who has paid you since',
    latest: burgerPayment('2026-10-12', '20.00', BURGER_NL, {category: 'INCOME'}),
  },
  {what: 'that refunded you since', latest: burgerPayment('2026-10-12', '4.00')},
  {
    what: 'with a newer payment left out of totals',
    latest: burgerPayment('2026-10-12', '-4.00', BURGER_NL, {leftOutOfTotals: true}),
  },
])
  test(`a merchant last paid two years ago ${what} opens on its months, and its weeks are drawn too`, async ({
    page,
    bankData,
  }) => {
    const paid = ['2024-08-10', '2024-07-10'].map((day) => burgerPayment(day, '-8.00'));
    await bankData(fetchedToday([latest, ...paid]));
    const {details} = await openBurger(page);
    const {overTime, interval, chart} = details;
    await expect(chart).toBeVisible();
    await expect(interval('Month')).toHaveAttribute('aria-selected', 'true');
    await interval('Week').click();
    await expect(interval('Week')).toHaveAttribute('aria-selected', 'true');
    await expect(chart).toBeVisible();
    await expect(overTime.getByText(/^No transactions/)).toHaveCount(0);
  });

test('a merchant whose only recent payment is after the last day every account covers opens on its years, and its empty months say there is nothing to show', async ({
  page,
  bankData,
}) => {
  await bankData({
    syncedAt: '2026-10-18T09:00:00.000Z',
    accounts: [
      {
        transactionsFetchedThrough: '2026-10-18',
        transactions: ['2026-10-15', '2024-08-10', '2024-07-10'].map((day) =>
          burgerPayment(day, '-8.00'),
        ),
      },
      {
        transactionsFetchedThrough: '2026-10-10',
        transactions: [burgerPayment('2024-01-05', '-9.00', 'Corner Shop', {merchant: undefined})],
      },
    ],
  });
  const {details} = await openBurger(page);
  const {overTime, interval, chart, items} = details;
  await expect(interval('Year')).toHaveAttribute('aria-selected', 'true');
  await expect(chart).toBeVisible();
  await expect(items).toHaveCount(3);
  await interval('Month').click();
  await expect(
    overTime.getByText('No transactions to show in the last 12 months', {exact: true}),
  ).toBeVisible();
  await expect(chart).toHaveCount(0);
  await overTime.getByRole('button', {name: 'Show by year'}).click();
  await expect(chart).toBeVisible();
});

test('a merchant last paid before the years its chart can show has no chart', async ({
  page,
  bankData,
}) => {
  await bankData(lastPaidIn(2016));
  const {details} = await openBurger(page);
  await expect(details.items).toHaveCount(3);
  await expect(details.overTime).toHaveCount(0);
});

test('a merchant whose only payment in the years its chart can show is on a hidden account has no chart', async ({
  page,
  bankData,
}) => {
  await bankData({
    syncedAt: '2026-10-18T09:00:00.000Z',
    accounts: [
      ...lastPaidIn(2016).accounts,
      {
        hidden: true,
        transactionsFetchedThrough: '2026-10-18',
        transactions: [burgerPayment('2026-10-12', '-8.00')],
      },
    ],
  });
  const years = page.waitForResponse(
    (response) => /\/merchants\/[^/]+\/periods\?.*interval=year/.test(response.url()),
    {timeout: 15_000},
  );
  const {details} = await openBurger(page);
  await years;
  await expect(details.items).toHaveCount(4);
  await expect(details.overTime).toHaveCount(0);
});

test('a merchant without transactions shows not found', async ({page, bankData}) => {
  await bankData(fetchedToday(burgerYear()));
  await page.goto(`/trends/categories/EATING_OUT?merchant=${UNKNOWN_MERCHANT}`);
  const {root, close} = merchantPanel(page);
  await expect(root.getByRole('heading', {name: "Couldn't find this merchant"})).toBeVisible();
  await close.click();
  await expect(page).toHaveURL('/trends/categories/EATING_OUT');
  await expect(root).toHaveCount(0);
});

test('a merchant can be closed while it loads, and one that fails offers to try again or close', async ({
  page,
  bankData,
}) => {
  await bankData(fetchedToday(burgerYear()));
  await page.setViewportSize({width: 900, height: 768});
  const release = await holdRequests(page, MERCHANT, {
    then: (route) => fulfillError(route, 500),
  });
  await page.goto(`/trends/categories/EATING_OUT?merchant=${UNKNOWN_MERCHANT}`);
  const {root, close} = merchantPanel(page);
  const loading = root.getByRole('status', {name: 'Loading merchant'});
  try {
    await expect(loading).toBeVisible();
    await close.click();
    await expect(root).toHaveCount(0);
    await page.goto(`/trends/categories/EATING_OUT?merchant=${UNKNOWN_MERCHANT}`);
    await expect(loading).toBeVisible();
  } finally {
    release();
  }
  await expect(root.getByRole('heading', {name: "Couldn't load this merchant"})).toBeVisible();
  expect(await countAfterToasts(page, page.getByText("Couldn't load this merchant"))).toBe(1);
  await expect(root.getByRole('button', {name: 'Try again'})).toBeVisible();
  await expect(root).toHaveRole('dialog');
  await close.click();
  await expect(page).toHaveURL('/trends/categories/EATING_OUT');
});

test('an invalid merchant id in the link opens the category without it', async ({
  page,
  bankData,
}) => {
  await bankData(fetchedToday(burgerYear()));
  await page.goto('/trends/categories/EATING_OUT?merchant=not-a-merchant');
  await expect(page.getByRole('region', {name: 'Top merchants'})).toBeVisible();
  await expect(merchantPanel(page).root).toHaveCount(0);
});

async function expectFingerScrollsToLast(page: Page, sheet: Locator) {
  const {all, rows} = merchantDetails(sheet);
  await expect(all).toHaveText('All 12');
  await animationsSettled(sheet);
  const box = await boxOf(sheet);
  const lastInSheet = () => isInScroller(rows.last());

  const cdp = await page.context().newCDPSession(page);
  const x = box.x + box.width / 2;
  const [from, to] = [box.y + box.height - 40, box.y + 120];
  const swipeUp = async () => {
    await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x, y: from}]});
    for (let step = 1; step <= 10; step++) {
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{x, y: from + ((to - from) * step) / 10}],
      });
      await page.evaluate(() => new Promise(requestAnimationFrame));
    }
    await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
  };

  expect(await lastInSheet()).toBe(false);
  await expect(async () => {
    if (!(await lastInSheet())) await swipeUp();
    expect(await lastInSheet()).toBe(true);
  }).toPass();
  expect((await boxOf(sheet)).y).toBe(box.y);
}

test.describe('on a touch phone', () => {
  test.use({viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true});
  test.skip(
    ({browserName}) => browserName !== 'chromium',
    'Touch gestures are sent with Chromium DevTools.',
  );

  test('each period of the table stands right above its own figures, at usual and 150% text', async ({
    page,
    bankData,
  }) => {
    await bankData(
      fetchedToday([
        ...burgerYear(),
        burgerPayment('2026-09-03', '2150.00', BURGER_NL, {category: 'INCOME'}),
      ]),
    );
    const {details} = await openBurger(page);
    await details.openTable.click();
    await expect(details.table.getByRole('columnheader')).toHaveCount(4);
    const expectPaired = async () => {
      await animationsSettled(details.root);
      const [september, august] = await Promise.all(
        ['September 2026', 'August 2026'].map(async (name) => {
          const row = details.table.getByRole('row', {name: new RegExp(`^${name}`)});
          return {
            period: await boxOf(row.getByRole('rowheader')),
            figure: await boxOf(row.getByRole('cell').first()),
          };
        }),
      );
      const toOwn = september.figure.y - september.period.y - september.period.height;
      const toNext = august.period.y - september.figure.y - september.figure.height;
      expect(toOwn).toBeLessThanOrEqual(1);
      expect(toNext).toBeGreaterThan(8);
    };
    await atUsualText(page, expectPaired);
    await atLargeText(page, expectPaired);
  });

  test('a finger scrolls a merchant opened from its category', async ({page, bankData}) => {
    await bankData(fetchedToday(burgerYear()));
    await page.goto(`/trends/categories/EATING_OUT?merchant=${await merchantIdOf(page, BURGER)}`);
    await expectFingerScrollsToLast(page, merchantPanel(page).root);
  });

  test('a finger scrolls a merchant opened from transaction details', async ({page, bankData}) => {
    const {bankAccounts} = await bankData(fetchedToday(burgerYear()));
    await page.goto(`/transactions?transactionId=${bankAccounts[0].transactionIds[0]}`);
    const details = transactionDetails(page);
    await details.merchant.click();
    await expectFingerScrollsToLast(page, details.root);
  });
});
