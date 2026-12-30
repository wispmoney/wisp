import type {Locator, Request} from '@playwright/test';
import type {BankTransactionCategoryUpdate} from '@wisp/contracts';

import {
  HOME_NOW,
  OCTOBER_NOW,
  cashFlowBankData,
  lateSavingsHome,
  paid,
} from '../../data/home-bank-data.data';
import {manyMarkets, withRows} from '../../data/spending-bank-data.data';
import {API_URL, APP_ORIGIN_HEADERS, expect, merchantPanel, test} from '../../fixtures';
import {failLaterPages, holdRequests, rateLimited, staggerHome} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {requestsAnswered, skipClock} from '../../utils/clock';
import {
  atLargeText,
  atUsualText,
  boxOf,
  expectLoaded,
  layoutShifts,
  pageScroller,
  setTextSize,
  wheelIntoView,
  wheelPage,
} from '../../utils/layout';
import {movedPlaces, recordPlaces} from '../../utils/placed';
import {recordQueries} from '../../utils/requests';
import {
  categoryPeriods,
  categoryRows,
  categorySpent,
  chosenAddress,
  openTrends,
  shownPeriod,
  spent,
  startMonthOn,
} from '../../utils/trends';

test.use({timezoneId: 'Europe/Amsterdam'});

const GROCERIES = '/trends/categories/GROCERIES';

for (const width of [390, 1440])
  test(`at ${width}px every period has its total and its months, with the chosen one in view`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 900});
    await openTrends(page, bankData, cashFlowBankData(), `${GROCERIES}?span=month`);
    const {amount, average, bars, label, region} = categorySpent(page);
    const tabs = categoryPeriods(page).getByRole('tab');
    const chosen = categoryPeriods(page).getByRole('tab', {selected: true});
    await expect(tabs).toHaveText([
      'This month',
      '6 months',
      '12 months',
      'All',
      '2026',
      '2025',
      '2024',
    ]);
    await expect(label).toHaveText('Spent so far, to 5 Nov');
    await expect(amount).toHaveText('€0.00');
    await expect(bars).toHaveCount(0);
    await expect(average).toHaveCount(0);

    await tabs.filter({hasText: 'All'}).click();
    await expect(page).toHaveURL(`${GROCERIES}?span=all`);
    await expect(amount).toHaveText('€11,500.00');
    await expect(average).toHaveText('Average month €500.00');
    await expect(label).toHaveText('Spent so far, 1 Dec 2024 – 5 Nov 2026');
    await expect(chosen).toBeInViewport({ratio: 1});
    const [last, content] = [await boxOf(chosen.locator('span')), await boxOf(region)];
    expect(last.x + last.width).toBeLessThanOrEqual(content.x + content.width);
    await expect(bars).toHaveAttribute(
      'aria-valuetext',
      'November 2026, so far, Spent €0.00, Average month €500.00',
    );
    const before = await boxOf(region);
    await tabs.filter({hasText: '6 months'}).click();
    await expect(amount).toHaveText('€2,500.00');
    await expect(chosen).toHaveText('6 months');
    await expect(label).toHaveText('Spent so far, to 5 Nov');
    expect((await boxOf(region)).y).toBe(before.y);
  });

for (const width of [390, 1480])
  test(`at ${width}px one month has only the usual gap under its total, the same while it loads`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 900});
    await openTrends(page, bankData, cashFlowBankData(), `${GROCERIES}?span=month`);
    const {amount, region} = categorySpent(page);
    await expect(amount).toHaveText('€0.00');
    const heading = page.getByRole('heading', {
      name: width === 390 ? 'Top merchants' : 'Transactions',
      exact: true,
    });
    const [title, total, place] = await Promise.all([heading, amount, region].map(boxOf));
    expect(title.y - total.y - total.height).toBeLessThanOrEqual(40);

    const release = await holdRequests(page, /\/bank-transactions\/(breakdown|spending-pace)\?/);
    try {
      await page.reload();
      await expect.poll(() => release.held.length).toBeGreaterThan(0);
      await expect(region.locator('[aria-busy]')).toBeVisible();
      expect(await boxOf(region)).toEqual(place);
    } finally {
      release();
    }
    await expect(amount).toHaveText('€0.00');
    expect(await boxOf(region)).toEqual(place);
  });

test('an opened quarter comes first in the strip, a broken period opens 12 months, and Back returns through the periods', async ({
  page,
  bankData,
}) => {
  await openTrends(
    page,
    bankData,
    cashFlowBankData(),
    `${GROCERIES}?interval=quarter&period=2026-07-01`,
  );
  const {amount} = categorySpent(page);
  const tabs = categoryPeriods(page).getByRole('tab');
  const chosen = categoryPeriods(page).getByRole('tab', {selected: true});
  await expect(tabs.first()).toHaveText('1 Jul – 30 Sep');
  await expect(chosen).toHaveText('1 Jul – 30 Sep');
  await expect(amount).toHaveText('€1,500.00');

  const merchants = page.getByRole('region', {name: 'Top merchants'});
  await merchants.getByRole('link').click();
  const merchant = merchantPanel(page);
  await tabs.filter({hasText: '2025'}).click();
  await expect(amount).toHaveText('€6,000.00');
  await expect(merchant.name('Example Market')).toBeVisible();
  await merchant.close.click();
  await expect(merchants).toBeVisible();
  await expect(page).toHaveURL(`${GROCERIES}?interval=year&period=2025-01-01`);

  const days = 'interval=custom&period=2026-10-01&to=2026-10-09';
  await page.goto(`/trends?${days}`);
  await categoryRows(page)
    .getByRole('link', {name: /^Groceries/})
    .click();
  await expect(chosen).toHaveText('1 – 9 Oct');
  expect(new URL(page.url()).searchParams.has('compare')).toBe(false);

  await page.goto(`${GROCERIES}?span=9m`);
  await expect(chosen).toHaveText('12 months');
  await expect(amount).toHaveText('€5,500.00');
  const answers = await holdRequests(page, /\/bank-transactions\/(breakdown|spending-pace)\?/);
  try {
    await tabs.filter({hasText: '2025'}).click();
    await expect.poll(() => answers.held.length).toBeGreaterThan(0);
    await expect(chosen).toHaveText('2025');
    await expect(chosen).toBeFocused();
    await expect(tabs).toHaveCount(7);
  } finally {
    answers();
  }
  await expect(amount).toHaveText('€6,000.00');
  await page.goBack();
  await expect(chosen).toHaveText('12 months');
  await expect(amount).toHaveText('€5,500.00');
});

test('at the end of December, with months from the 25th, All reads twenty years of months', async ({
  page,
  bankData,
}) => {
  await bankData(cashFlowBankData());
  await startMonthOn(page, 25);
  await page.clock.setFixedTime(new Date('2026-12-27T12:00:00.000Z'));
  await page.goto(`${GROCERIES}?span=all`);
  await expect(categorySpent(page).amount).toHaveText('€11,500.00');
});

test('an account that joined later is named under the average with its first day, and one without transactions keeps the periods to choose', async ({
  page,
  bankData,
}) => {
  const data = cashFlowBankData();
  data.accounts.push(
    {
      alias: 'Savings',
      transactionsFetchedThrough: '2026-11-05',
      transactions: [paid('2025-12-10', '-20.00', 'Example Market', 'GROCERIES')],
    },
    {alias: 'Empty', transactions: []},
  );
  await page.clock.setFixedTime(HOME_NOW);
  const [{bankAccounts}] = [await bankData(data)];
  await page.goto(`${GROCERIES}?span=all`);
  const {region} = categorySpent(page);
  await expect(region).toContainText('Savings counts from 10 Dec 2025');
  await expect(region).not.toContainText('counts from 1 Dec');

  await page.goto(`${GROCERIES}?${chosenAddress([bankAccounts[2].id])}`);
  await expect(categoryPeriods(page).getByRole('tab')).toHaveText([
    'This month',
    '6 months',
    '12 months',
    'All',
    '2026',
    '2025',
    '2024',
  ]);
});

test('more than two years of months are drawn as years, and a year opens on the page', async ({
  page,
  bankData,
}) => {
  await openTrends(
    page,
    bankData,
    cashFlowBankData({firstMonth: '2023-07'}),
    `${GROCERIES}?span=all`,
  );
  const {amount, bars, region} = categorySpent(page);
  await expect(amount).toHaveText('€20,000.00');
  await bars.focus();
  await expect(bars).toHaveAttribute('aria-valuetext', '2026, so far, Spent €5,000.00');
  await page.keyboard.press('Home');
  await expect(bars).toHaveAttribute('aria-valuetext', /^1 Jul – 31 Dec 2023.*Spent €3,000\.00$/);
  await page.keyboard.press('ArrowRight');
  await expect(bars).toHaveAttribute('aria-valuetext', '2024, Spent €6,000.00');
  await region.getByRole('link', {name: /^Open year/}).click();
  await expect(page).toHaveURL(`${GROCERIES}?interval=year&period=2024-01-01`);
  await expect(amount).toHaveText('€6,000.00');
});

test('pressing or dragging a bar reads its month, and only the link beside it opens the category in that month, with the comparison kept, also in a new tab', async ({
  page,
  context,
  bankData,
}) => {
  await page.setViewportSize({width: 1024, height: 1200});
  const address = `${GROCERIES}?compare=previous`;
  await openTrends(page, bankData, cashFlowBankData(), address);
  const {amount, bars, region} = categorySpent(page);
  await expect(bars).toBeVisible();
  await expectLoaded(page);
  const box = await boxOf(bars);
  const july = {x: box.x + box.width * (7.5 / 12), y: box.y + box.height / 2};
  await page.mouse.move(july.x, july.y);
  await page.mouse.down();
  await page.mouse.move(july.x - 6, july.y + 20, {steps: 8});
  await page.mouse.up();
  await expect(bars).toHaveAttribute('aria-valuetext', /^July 2026, Spent €500\.00/);
  await expect(page).toHaveURL(address);

  const open = region.getByRole('link', {name: 'Open July', exact: true});
  const popup = context.waitForEvent('page');
  await open.click({button: 'middle'});
  await expect(await popup).toHaveURL(`${GROCERIES}?period=2026-07-01&compare=previous`);
  await expect(page).toHaveURL(address);
  await region.getByRole('button', {name: 'Month by month'}).click();
  await page
    .getByRole('dialog', {name: 'Month by month'})
    .getByRole('row', {name: /^June 2026/})
    .getByRole('link')
    .click();
  await expect(page).toHaveURL(`${GROCERIES}?period=2026-06-01&compare=previous`);
  await expect(amount).toHaveText('€500.00');
});

test('scrolling loads every transaction once, a failed page keeps the rows, and Back from one returns to its place', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 844});
  await bankData(manyMarkets());
  await page.clock.setFixedTime(HOME_NOW);
  const later = await failLaterPages(page, '**/bank-transactions?**', (params) =>
    params.get('pagination[pageIndex]') === '1' ? '1' : null,
  );
  await page.goto(`${GROCERIES}?interval=year&period=2026-01-01`);
  const list = page.getByRole('region', {name: 'Transactions'});
  const rows = list.getByRole('listitem');
  await expect(rows).toHaveCount(50);
  await wheelPage(page.getByRole('main'), 3000);
  await expect(list.getByRole('alert')).toContainText('Try again');
  await expect(rows).toHaveCount(50);
  later.failing = false;
  await list.getByRole('button', {name: 'Try again'}).click();
  await expect(rows).toHaveCount(100);
  await rows.last().getByRole('link').focus();
  await page.keyboard.press('End');
  await expect(rows).toHaveCount(130);
  const names = await rows.getByText(/^Example Market \d{3}$/).allTextContents();
  expect(new Set(names).size).toBe(120);

  const row = rows.nth(80).getByRole('link');
  await row.focus();
  const before = await boxOf(row);
  await row.click();
  await expect(page).toHaveURL(/\/transactions\?.*transactionId=/);
  await page.goBack();
  await expect(row).toBeFocused();
  expect((await boxOf(row)).y).toBeCloseTo(before.y, 0);

  await categoryPeriods(page).getByRole('tab', {name: '2025'}).click();
  await expect(rows).toHaveCount(12);
});

test('Back to Trends returns to the row it was opened from, also after another span or a reload, and opens the period chosen on the page', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 600});
  await openTrends(page, bankData, cashFlowBankData(), '/trends?period=2026-06-01');
  const row = categoryRows(page).filter({hasText: 'Groceries'}).getByRole('link');
  const back = page.getByRole('link', {name: 'Back to Trends'});
  const periods = categoryPeriods(page);
  await expect(row).toBeVisible();
  await expectLoaded(page);
  await wheelPage(page.getByRole('main'), (await boxOf(row)).y - 250);
  const {y} = await boxOf(row);
  expect(await pageScroller(page).evaluate(({scrollTop}) => scrollTop)).toBeGreaterThan(60);
  const stay = () => expect(periods).toBeVisible();
  const chooseSpan = () => periods.getByRole('tab', {name: '12 months'}).click();
  const reload = async () => {
    await chooseSpan();
    await page.reload();
  };
  for (const look of [stay, chooseSpan]) {
    await row.press('Enter');
    await look();
    await expect(categorySpent(page).amount).toBeVisible();
    await back.click();
    await expect(page).toHaveURL('/trends?period=2026-06-01');
    await expect(row).toBeFocused();
    expect((await boxOf(row)).y).toBeCloseTo(y, 0);
  }

  await row.press('Enter');
  await reload();
  await back.click();
  await expect(page).toHaveURL('/trends?period=2026-06-01');
  await expect(row).toBeVisible();
  await page.goForward();
  await expect(categorySpent(page).amount).toBeVisible();
  await back.click();
  await expect(page).toHaveURL('/trends?period=2026-06-01');

  await row.press('Enter');
  await periods.getByRole('tab', {name: '2025'}).click();
  await expect(categorySpent(page).amount).toBeVisible();
  await back.click();
  await expect(page).toHaveURL(/\/trends\?interval=year&period=2025/);

  await page.goto(GROCERIES);
  await back.click();
  await expect(page).toHaveURL('/trends');
});

test('the chosen accounts come along from Trends, and transactions without an exchange rate are named beside the total, and after the list on a phone', async ({
  page,
  bankData,
}) => {
  await page.clock.setFixedTime(OCTOBER_NOW);
  const [current, savings] = lateSavingsHome();
  const [{bankAccounts}] = await Promise.all([
    bankData(withRows(current, paid('2026-09-10', '-45.00', 'Example Store', 'SHOPPING'))),
    bankData(savings),
  ]);
  await page.setViewportSize({width: 1440, height: 900});
  const chosen = chosenAddress([bankAccounts[0].id]);
  await page.goto(`/trends?${chosen}`);
  const groceries = categoryRows(page).filter({hasText: 'Groceries'});
  const amount = (await groceries.getByText(/^€/).first().textContent())!;
  await groceries.getByRole('link').click();
  await expect(page.getByRole('button', {name: 'Filter by account, 1 chosen'})).toBeVisible();
  await expect(categorySpent(page).amount).toHaveText(amount);

  await page.goto(`/trends/categories/SHOPPING?span=month&${chosen}`);
  await expect(
    page.getByText('No Shopping transactions count in totals in this period'),
  ).toBeVisible();
  await expect(page.getByText('No merchants count in totals in this period')).toBeVisible();
  const missing = page.getByRole('link', {name: "1 transaction isn't in EUR totals"});
  await missing.click();
  await expect(page.getByText('Example Travel Shop')).toBeVisible();
  await page.goBack();
  await expect(missing).toBeFocused();
  const beside = await boxOf(categorySpent(page).label);
  expect((await boxOf(missing)).y).toBeLessThan(beside.y + beside.height);

  await page.setViewportSize({width: 390, height: 900});
  await page.goto(`/trends/categories/SHOPPING?${chosen}`);
  const last = page.getByRole('region', {name: 'Transactions'}).getByRole('listitem').last();
  await expect(last).toBeVisible();
  const above = await boxOf(last);
  expect((await boxOf(missing)).y).toBeGreaterThanOrEqual(above.y + above.height);
});

test('a month whose only payment has no exchange rate never says it has none while their count loads or fails', async ({
  page,
  bankData,
}) => {
  await page.clock.setFixedTime(OCTOBER_NOW);
  const [current] = lateSavingsHome();
  await bankData(current);
  let failing = true;
  const isCount = (request: Request) =>
    new URL(request.url()).searchParams.get('filter[baseAmount]') === 'MISSING';
  await rateLimited(page, '**/bank-transactions?**', {when: (one) => failing && isCount(one)});
  const release = await holdRequests(page, '**/bank-transactions?**', {when: isCount});
  const transactions = page.getByRole('region', {name: 'Transactions'});
  const none = transactions.getByText(/^No Shopping transactions/);
  try {
    await page.goto('/trends/categories/SHOPPING?span=month');
    await expect.poll(() => release.held.length).toBe(1);
    await expect(categorySpent(page).amount).toHaveText('€0.00');
    await expectLoaded(page.getByRole('region', {name: 'Top merchants'}));
    await expect(transactions).toContainText('Loading transactions');
    await expect(none).toHaveCount(0);
  } finally {
    release();
  }
  await expect(transactions.getByRole('alert')).toContainText("Couldn't load transactions");
  await expect(none).toHaveCount(0);
  failing = false;
  await transactions.getByRole('button', {name: 'Try again'}).click();
  await expect(none).toHaveText('No Shopping transactions count in totals in this period');
  await expect(transactions.getByRole('alert')).toHaveCount(0);
});

test('a payment that leaves the category elsewhere leaves a list of two pages together with its amount, the reader keeps their place, and a list up to another day is asked for once', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 844});
  await bankData(manyMarkets());
  await page.clock.install({time: HOME_NOW});
  await page.goto(`${GROCERIES}?interval=year&period=2026-01-01`);
  const {amount} = categorySpent(page);
  await expect(amount).toHaveText('€12,260.00');
  const rows = page.getByRole('region', {name: 'Transactions'}).getByRole('listitem');
  await expect(rows).toHaveCount(50);
  const moved = rows.filter({hasText: 'Example Market 009'});
  const address = (await moved.getByRole('link').getAttribute('href'))!;
  const id = new URL(address, page.url()).searchParams.get('transactionId');
  await wheelPage(page.getByRole('main'), 3000);
  await expect(rows).toHaveCount(100);
  const read = rows.nth(60).getByRole('link');
  await read.focus();

  const elsewhere = await page.request.patch(`${API_URL}/bank-transactions/${id}/category`, {
    headers: APP_ORIGIN_HEADERS,
    data: {category: 'SHOPPING'} satisfies BankTransactionCategoryUpdate,
  });
  expect(elsewhere.status()).toBe(200);
  await skipClock(page, 31_000);
  await expect(amount).toHaveText('€12,251.00');
  await expect(moved).toHaveCount(0);
  await expect(rows).toHaveCount(100);
  await expect(page.locator(':focus')).toBeInViewport();

  const inNewList = (query: URLSearchParams) => query.get('filter[date][to]') === '2026-11-03';
  const asked = recordQueries(page, /\/bank-transactions$/, inNewList).all;
  await bankData({
    syncedAt: '2026-11-03T11:00:00.000Z',
    accounts: [
      {
        transactionsFetchedThrough: '2026-11-03',
        transactions: [paid('2026-10-02', '-3.00', 'Example Kiosk', 'GROCERIES')],
      },
    ],
  });
  await skipClock(page, 31_000);
  await expect(amount).toHaveText('€12,254.00');
  await expect(rows.filter({hasText: 'Example Kiosk'})).toHaveCount(1);
  await nextFrames(page);
  await requestsAnswered(page);
  const pages = asked.map((query) => query.get('pagination[pageIndex]'));
  expect(['0', '0,1']).toContain(pages.join());
  await expect(rows).toHaveCount(50 * pages.length);
});

test('merchants and transactions that cannot load say so on their own, and an unknown category opens Trends', async ({
  page,
  bankData,
}) => {
  await bankData(cashFlowBankData());
  await page.clock.setFixedTime(HOME_NOW);
  let failing = true;
  for (const read of ['**/merchants?**', '**/bank-transactions?**'])
    await rateLimited(page, read, {
      body: {statusCode: 429, message: 'Too Many Requests'},
      when: () => failing,
    });
  await page.goto(GROCERIES);
  const merchants = page.getByRole('region', {name: 'Top merchants'});
  const transactions = page.getByRole('region', {name: 'Transactions'});
  await expect(categorySpent(page).amount).toHaveText('€5,500.00');
  await expect(merchants.getByRole('alert')).toContainText("Couldn't load merchants");
  await expect(transactions.getByRole('alert')).toContainText("Couldn't load transactions");
  failing = false;
  await merchants.getByRole('button', {name: 'Try again'}).click();
  await transactions.getByRole('button', {name: 'Try again'}).click();
  await expect(merchants.getByRole('listitem')).toHaveText([
    'Example Market11 transactions€5,500.00',
  ]);
  await expect(transactions.getByRole('listitem')).toHaveCount(11);
  await expect(transactions.getByRole('listitem').first()).toHaveText(
    /^\d+ Oct\s*Example Market, \d+ Oct\s*-€500\.00$/,
  );

  await page.goto(`${GROCERIES}?span=month`);
  await expect(merchants).toContainText('No merchants in this period');
  await expect(transactions).toContainText('No Groceries transactions in this period');

  await page.goto('/trends/categories/NO_SUCH');
  await expect(page.getByRole('heading', {level: 1})).toHaveText("Couldn't find this category");
  await expect(page.getByText("Couldn't find this category")).toHaveCount(1);
  await page.getByRole('link', {name: 'Open Trends'}).click();
  await expect(spent(page).amount).toBeVisible();
});

test('on a phone, merchants that load after all leave the transactions where they are, and a payment shows its date without the page’s category', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 844});
  await bankData(manyMarkets());
  await page.clock.setFixedTime(HOME_NOW);
  let failing = false;
  await rateLimited(page, '**/merchants?**', {
    body: {statusCode: 429, message: 'Too Many Requests'},
    when: () => failing,
  });
  await page.goto(GROCERIES);
  const merchants = page.getByRole('region', {name: 'Top merchants'});
  const transactions = page.getByRole('region', {name: 'Transactions'});
  await expect(merchants.getByRole('listitem')).toHaveCount(6);
  await expect(transactions.getByRole('listitem').last()).toHaveText(
    /^Example Market( \d{3})?\d+ \w{3}( 2025)?-€[\d.]+$/,
  );
  failing = true;
  await page.evaluate(() => localStorage.removeItem('wisp-offline-cache'));
  await page.reload();
  await expect(merchants.getByRole('alert')).toContainText("Couldn't load merchants");
  await expect(transactions.getByRole('listitem').first()).toBeVisible();
  const roomAbove = async () => (await boxOf(transactions)).y - (await boxOf(merchants)).y;
  const before = await roomAbove();
  failing = false;
  await merchants.getByRole('button', {name: 'Try again'}).click();
  await expect(merchants.getByRole('listitem')).toHaveCount(6);
  expect(await roomAbove()).toBeCloseTo(before, 0);
});

test('a payment on a category’s page shows its note and tags at the height of one without, with one account too', async ({
  page,
  bankData,
}) => {
  const DELI = 'Example Deli and Bakery by the Old Harbour';
  await bankData(
    withRows(cashFlowBankData(), paid('2026-09-15', '-8.00', 'Example Bakery', 'GROCERIES'), {
      ...paid('2026-09-15', '-9.00', DELI, 'GROCERIES'),
      note: 'Shared dinner',
      tags: [
        {name: 'Garden party', color: 'blue'},
        {name: 'Shared', color: 'orange'},
      ],
    }),
  );
  await page.clock.setFixedTime(HOME_NOW);
  const rows = page.getByRole('region', {name: 'Transactions'}).getByRole('listitem');
  const signed = rows.filter({hasText: DELI}).first();
  const plain = rows.filter({hasText: 'Example Bakery'}).first();
  for (const [width, tags] of [
    [1440, /^Garden party\+1/],
    [1000, /^Garden party\+1/],
    [390, '2'],
    [320, '2'],
  ] as const) {
    await page.setViewportSize({width, height: 900});
    await page.goto(GROCERIES);
    await expect(signed.getByRole('link')).toHaveAccessibleName(
      /^Example Deli and Bakery by the Old Harbour.*, note: Shared dinner, tagged Garden party, Shared /,
    );
    for (const at of [atUsualText, atLargeText])
      await at(page, async () => {
        const shown = signed.locator('[data-sign]').filter({visible: true});
        await expect(shown).toHaveText(['', tags]);
        const {height} = await boxOf(plain);
        expect((await boxOf(signed)).height, `${width}px`).toBeCloseTo(height, 1);
      });
  }
});

test('with months from the 25th a period reads the same here and on Trends, and a day chosen elsewhere reaches the next period with its months', async ({
  page,
  bankData,
}) => {
  await openTrends(page, bankData, cashFlowBankData(), GROCERIES);
  const tabs = categoryPeriods(page).getByRole('tab');
  const {bars} = categorySpent(page);
  await expect(bars).toHaveAttribute('aria-valuetext', /^November 2026, so far, /);
  await startMonthOn(page, 25);
  await tabs.filter({hasText: '6 months'}).click();
  await expect(bars).toHaveAttribute('aria-valuetext', /^25 Oct – 24 Nov, so far, /);

  for (const [search, name, spentIn] of [
    ['period=2026-11-01', '25 Oct – 24 Nov', 'Spent so far, 25 Oct – 5 Nov'],
    ['period=2026-10-01', '25 Sep – 24 Oct', 'Spent'],
    [
      'interval=year&period=2026-11-01',
      '25 Jan 2026 – 24 Jan 2027',
      'Spent so far, 25 Jan – 5 Nov',
    ],
  ]) {
    await page.goto(`/trends?${search}`);
    await expect(shownPeriod(page, name)).toBeVisible();
    await page.goto(`${GROCERIES}?${search}`);
    await expect(categorySpent(page).label).toHaveText(spentIn);
  }
});

test('with months from the 25th the years start with the first payment, and the strip stays while a failed read is tried again', async ({
  page,
  bankData,
}) => {
  await bankData({
    syncedAt: '2026-11-05T11:00:00.000Z',
    accounts: [
      {
        transactionsFetchedThrough: '2026-11-05',
        transactions: [
          paid('2025-01-28', '-20.00', 'Example Market', 'GROCERIES'),
          paid('2026-10-09', '-30.00', 'Example Market', 'GROCERIES'),
        ],
      },
    ],
  });
  await startMonthOn(page, 25);
  await page.clock.setFixedTime(HOME_NOW);
  const tabs = categoryPeriods(page).getByRole('tab');
  const chosen = categoryPeriods(page).getByRole('tab', {selected: true});
  await page.goto(GROCERIES);
  await expect(tabs).toHaveText(['This month', '6 months', '12 months', 'All', '2026', '2025']);

  await page.evaluate(() => localStorage.removeItem('wisp-offline-cache'));
  let failing = true;
  await rateLimited(page, '**/bank-transactions/spending-pace?**', {
    body: {statusCode: 429, message: 'Too Many Requests'},
    when: () => failing,
  });
  await page.reload();
  const again = page.getByRole('main').getByRole('button', {name: 'Try again'});
  await expect(again).toBeVisible();
  await expect(tabs).toHaveText(['This month', '6 months', '12 months', 'All', '2026']);
  failing = false;
  const answers = await holdRequests(page, '**/bank-transactions/spending-pace?**');
  try {
    await again.click();
    await expect.poll(() => answers.held.length).toBeGreaterThan(0);
    await chosen.focus();
    await expect(tabs).toHaveCount(5);
    await expect(chosen).toBeFocused();
  } finally {
    answers();
  }
  await expect(categorySpent(page).amount).toHaveText('€30.00');
  await expect(tabs).toHaveCount(6);
  await expect(chosen).toBeFocused();
});

for (const [width, text] of [
  [320, '150%'],
  [360, '125%'],
  [390, '100%'],
  [390, '150%'],
] as const)
  test(`at ${width}px and ${text} text, with one account, grey transactions stand where the loaded ones come, also for the next page`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 844});
    await setTextSize(page, text);
    await bankData(manyMarkets());
    await page.clock.setFixedTime(HOME_NOW);
    const list = page.getByRole('region', {name: 'Transactions'});
    const bones = list.locator('[data-bone-row]');
    const headingRoom = (section: Locator, rows: string) =>
      section.evaluate(
        (part, first) =>
          part.querySelector(first)!.getBoundingClientRect().y - part.getBoundingClientRect().y,
        rows,
      );
    const inRow = async (row: Locator) => {
      const [room, mark] = [await boxOf(row), await boxOf(row.locator('.size-mark'))];
      return {mark: mark.x - room.x, markTop: mark.y - room.y, height: room.height};
    };
    const merchants = await holdRequests(page, '**/merchants?**');
    const next = await holdRequests(page, /bank-transactions\?.*pageIndex%5D=1(&|$)/);
    const first = await holdRequests(page, /bank-transactions\?.*pageIndex%5D=0(&|$)/);
    try {
      await page.goto(GROCERIES);
      const together = page
        .getByRole('main')
        .locator('[aria-busy] > [aria-hidden] > div')
        .filter({has: page.locator('[data-bone-row]')});
      await expect(together).toHaveCount(2);
      const grey = together.last();
      const underHeading = await headingRoom(grey, '[data-bone-row]');
      merchants();
      await expect(bones.first()).toBeVisible();
      const waiting = await inRow(bones.first());
      first();
      const row = list.getByRole('listitem').first();
      await expect(row).toBeVisible();
      expect(layoutShifts(waiting, await inRow(row))).toEqual([]);
      expect(layoutShifts(underHeading, await headingRoom(list, 'li'))).toEqual([]);
      await wheelIntoView(page, list.locator('[data-list-end]'));
      await expect(bones.first()).toBeVisible();
      expect(layoutShifts(waiting, await inRow(bones.first()))).toEqual([]);
    } finally {
      merchants();
      first();
      next();
    }
  });

const STAGGER: [string, number][] = [
  ['**/bank-transactions/cash-flow?**', 100],
  ['**/bank-transactions/breakdown?**', 200],
  ['**/bank-transactions/spending-pace?**', 400],
  ['**/bank-connections', 500],
  ['**/bank-connections/coverage?**', 700],
  ['**/merchants?**', 900],
  ['**/bank-transactions?**', 1100],
];

for (const {width, text} of [
  {width: 390, text: '100%'},
  {width: 320, text: '150%'},
  {width: 1000, text: '150%'},
])
  test(`at ${width}px and ${text} text nothing readable on a category’s page moves on a first visit or the next one, with its answers one by one`, async ({
    page,
    bankData,
  }) => {
    test.setTimeout(30_000);
    for (const bank of lateSavingsHome()) await bankData(bank);
    await setTextSize(page, text);
    await page.setViewportSize({width, height: 900});
    await page.clock.install({time: OCTOBER_NOW});
    await recordPlaces(page);
    (await staggerHome(page, STAGGER)).release();
    const visit = async () => {
      await page.goto(GROCERIES);
      await expect(categorySpent(page).amount).toBeVisible();
      await expect(categorySpent(page).region).toContainText('Savings');
      await expect(
        page.getByRole('region', {name: 'Transactions'}).getByRole('listitem').first(),
      ).toBeVisible();
      await expectLoaded(page);
      return movedPlaces(page);
    };
    expect(await visit(), 'first visit').toEqual([]);
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('wisp-offline-cache')))
      .toContain('"coverage"');
    expect(await visit(), 'next visit').toEqual([]);
  });
