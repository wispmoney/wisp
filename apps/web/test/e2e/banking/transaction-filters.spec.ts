import type {Page} from '@playwright/test';
import type {ErrorResponse, TestBankTransactionInput} from '@wisp/contracts';

import {
  API_URL,
  expect,
  filterPanel,
  rowParts,
  test,
  transactionDetails,
  transactionList,
  transactionRow,
} from '../../fixtures';
import {
  TOO_MANY_REQUESTS,
  fulfillJson,
  holdRequests,
  routeBankConnectionsApi,
} from '../../utils/api-mocks';
import {animationsSettled, boxOf, expectNoHorizontalOverflow} from '../../utils/layout';
import {rowTint} from '../../utils/row-state';
import {refocus} from '../../utils/saved-data';
import {countAfterToasts} from '../../utils/toasts';
import {filterChip} from '../../utils/transaction-filters';

// Playwright: page.route misses requests a service worker answers.
test.use({serviceWorkers: 'block'});

const COFFEE = 'Coffee shop';
const coffee = (overrides: Partial<TestBankTransactionInput> = {}): TestBankTransactionInput => ({
  amount: '-4.50',
  transactionDate: '2026-08-24',
  bookingDate: '2026-08-26',
  description: COFFEE,
  ...overrides,
});
const CATEGORIZED: TestBankTransactionInput[] = [
  coffee({category: 'EATING_OUT', categoryStatus: 'COMPLETED', categorySource: 'MANUAL'}),
  {
    amount: '100.00',
    bookingDate: '2026-08-19',
    description: 'Salary',
    category: 'SHOPPING',
    categoryStatus: 'COMPLETED',
    categorySource: 'HISTORY',
  },
  {
    amount: '-12.50',
    bookingDate: '2026-08-17',
    description: 'Provider purchase',
    category: 'NEEDS_REVIEW',
    categoryStatus: 'COMPLETED',
    categorySource: 'AI',
  },
  {amount: '-3.00', bookingDate: '2026-08-16', description: 'Uncategorized purchase'},
];

test('shows a currency exchange as internal activity, not a category, and filters to it', async ({
  page,
  bankData,
}) => {
  test.slow();
  await bankData({
    accounts: [
      {
        transactions: [
          {amount: '-10.00', bookingDate: '2026-08-25', description: 'Exchanged to GBP'},
          coffee(),
        ],
      },
      {
        currency: 'GBP',
        transactions: [
          {
            amount: '8.60',
            bookingDate: '2026-08-25',
            currency: 'GBP',
            description: 'Exchanged to GBP',
          },
        ],
      },
    ],
  });
  await page.goto('/transactions');

  const list = transactionList(page);
  const exchange = rowParts(
    list.rows.filter({hasText: 'Exchanged to GBP'}).filter({hasText: '-€10.00'}),
  );
  await expect(exchange.line).toHaveText('Currency exchange');

  await exchange.open.click();
  const details = transactionDetails(page);
  await expect(details.root).toBeVisible();
  await expect(details.root.getByText('Currency exchange', {exact: true}).first()).toBeVisible();
  const movement = details.root.getByRole('region', {name: 'Internal movement'});
  await expect(movement.getByRole('heading', {name: 'One currency to another'})).toBeVisible();
  await expect(movement).toContainText('Excluded from income and spending');
  await expect(details.category).toHaveCount(0);
  await expect(movement.getByText('Exchange rate unavailable', {exact: true})).toBeVisible();
  await details.close.click();

  const filters = await filterPanel(page).open('Cash flow');
  const activityOption = filters.getByRole('option', {name: 'Currency exchange', exact: true});
  await expect(activityOption).toHaveAccessibleDescription('Not selected');
  await activityOption.click();
  await expect(activityOption).toHaveAccessibleDescription('Selected');
  await expect(list.rows).toHaveCount(2);
  await expect(exchange.root).toBeVisible();
  await expect(filterChip(page, 'Currency exchange')).toBeVisible();
  await page.keyboard.press('Escape');

  await page.goto('/transactions');
  await filterPanel(page).open('Cash flow');
  await page.getByRole('option', {name: 'Currency exchange', exact: true}).click();
  await expect(list.rows).toHaveCount(2);
  await page.keyboard.press('Escape');
  await page.goBack();
  await expect(filterPanel(page).trigger).toBeVisible();
  await expect(transactionRow(page, COFFEE).root).toBeVisible();

  await page.setViewportSize({width: 393, height: 852});
  await page.goto('/transactions');
  const sheet = await filterPanel(page).open('Cash flow');
  await sheet.getByRole('option', {name: 'Currency exchange', exact: true}).click();
  await filterPanel(page).close();
  await expect(list.rows).toHaveCount(2);
  await expect(exchange.line).toHaveText('Currency exchange');
});

for (const {accounts, kind} of [
  {kind: 'one account', accounts: [{transactions: [coffee()]}]},
  {
    kind: 'one active account beside an account the bank no longer reports',
    accounts: [{transactions: [coffee()]}, {isActive: false, transactions: [coffee()]}],
  },
]) {
  test(`with ${kind}, the filters offer no bank account filter`, async ({page, bankData}) => {
    await bankData({accounts});
    await page.goto('/transactions');
    await filterPanel(page).trigger.click();
    const {root} = filterPanel(page);
    await expect(root.getByRole('button', {name: /^Cash flow/})).toBeVisible();
    await expect(root.getByRole('button', {name: /^Bank accounts/})).toHaveCount(0);
  });
}

test('says in the filters when bank accounts cannot be loaded and how long to wait, through a refetch, and loads them on Try again', async ({
  page,
  bankData,
}) => {
  await bankData({accounts: [{transactions: [coffee()]}]});
  let available = false;
  await routeBankConnectionsApi(page, async (route) => {
    if (available) return route.fallback();
    await fulfillJson<ErrorResponse>(route, TOO_MANY_REQUESTS, 429);
  });

  await page.goto('/transactions');
  const filters = await filterPanel(page).open('Bank accounts');
  const alert = filters.getByRole('alert');
  await expect(alert.getByRole('heading')).toHaveText("Couldn't load bank accounts");
  await expect(alert).toContainText('Too many requests for now. Try again in about 30 seconds.');
  await expect(alert).toContainText(/429 · \d{2}:\d{2}/);
  expect(await countAfterToasts(page, page.getByText(/Too many requests/))).toBe(1);

  const releaseRefetch = await holdRequests(page, `${API_URL}/bank-connections`);
  try {
    await refocus(page);
    await expect.poll(() => releaseRefetch.held.length).toBe(1);
    await expect(alert).toContainText('Too many requests for now. Try again in about 30 seconds.');
    await expect(alert).toContainText(/429 · \d{2}:\d{2}/);

    available = true;
    await alert.getByRole('button', {name: 'Try again'}).press('Enter');
    const retrying = alert.getByRole('button', {name: 'Trying again…'});
    await expect(retrying).toBeDisabled();
    await expect(retrying).toBeFocused();
  } finally {
    releaseRefetch();
  }
  await expect(filters.getByRole('button', {name: /^Cash flow/})).toBeVisible();
  await expect(filters.getByRole('button', {name: /^Bank accounts/})).toHaveCount(0);
});

test('filters by bank account and by a booking day picked in the calendar', async ({
  page,
  bankData,
}) => {
  await bankData({
    accounts: [
      {
        alias: 'Daily spending',
        transactions: [
          coffee(),
          {amount: '-12.50', bookingDate: '2026-08-17', description: 'Provider purchase'},
        ],
      },
      {
        alias: 'Secondary spending',
        transactions: [{amount: '-8.00', bookingDate: '2026-08-24', description: 'Other purchase'}],
      },
    ],
  });
  await page.goto('/transactions');

  await filterPanel(page).open('Bank accounts');
  await page.getByRole('option', {name: /Daily spending/}).click();
  await expect(page).toHaveURL(/bankAccountIds/);
  await expect(transactionRow(page, COFFEE).root).toBeVisible();
  await expect(transactionRow(page, 'Other purchase').root).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(filterPanel(page).root).toBeHidden();

  await filterPanel(page).open('Date');
  await page.getByRole('radio', {name: 'Custom', exact: true}).click();
  const today = new Date();
  const monthsBack = (today.getFullYear() - 2026) * 12 + today.getMonth() - 7;
  for (let month = 0; month < monthsBack; month++)
    await page.getByRole('button', {name: 'Go to previous month'}).click();
  await expect(page.getByText('August 2026', {exact: true})).toBeVisible();
  await page.getByRole('dialog').getByRole('gridcell', {name: '24'}).last().click();

  await expect(page).toHaveURL(/[?&]date=/);
  await expect(transactionRow(page, COFFEE).root).toBeVisible();
  await expect(transactionRow(page, 'Provider purchase').root).toBeHidden();
});

test.describe('the date range filter', () => {
  test.use({viewport: {width: 1280, height: 720}, timezoneId: 'Europe/Amsterdam'});

  const TODAY = new Date('2026-11-18T12:00:00+01:00');
  const lastYear = TODAY.getFullYear() - 1;
  const targetYear = lastYear - 2;
  const march = `${targetYear}-03`;
  const dateParam = (from: string, to: string) => encodeURIComponent(JSON.stringify({from, to}));
  const dateRanges = async (page: Page) => {
    const panel = await filterPanel(page).open('Date');
    const ranges = panel.getByRole('radiogroup', {name: 'Date range'});
    return {
      ranges,
      range: (name: string) => ranges.getByRole('radio', {name, exact: true}),
      checked: ranges.getByRole('radio', {checked: true}),
      calendar: panel.getByRole('grid'),
    };
  };

  test.beforeEach(async ({page, bankData}) => {
    await page.clock.setFixedTime(TODAY);
    await bankData({accounts: [{transactions: [coffee()]}]});
  });

  test('picks a ready-made date range from the list', async ({page}) => {
    await page.goto('/transactions');
    const {ranges, range, checked, calendar} = await dateRanges(page);
    await expect(ranges.getByRole('radio')).toHaveText([
      'This week',
      'Last week',
      'This month',
      'Last month',
      'Last 30 days',
      'This year',
      'Last year',
      'Last 365 days',
      'Custom',
    ]);
    await expect(checked).toHaveCount(0);
    await expect(calendar).toHaveCount(0);

    await range('Last year').click();
    await expect(page).toHaveURL(/[?&]date=/);
    expect(JSON.parse(new URL(page.url()).searchParams.get('date')!)).toEqual({
      from: `${lastYear}-01-01`,
      to: `${lastYear}-12-31`,
    });
    await expect(filterChip(page, 'Last year')).toBeVisible();
    await expect(checked).toHaveText(['Last year']);
    await expect(calendar).toHaveCount(0);
  });

  test('under Custom, opens the calendar on the range picked before, with its year chosen in the year list', async ({
    page,
  }) => {
    await page.goto(`/transactions?date=${dateParam(`${lastYear}-01-01`, `${lastYear}-12-31`)}`);
    const {range, checked, calendar} = await dateRanges(page);
    await expect(checked).toHaveText(['Last year']);

    await range('Custom').click();
    await expect(checked).toHaveText(['Custom']);
    await expect(calendar).toBeVisible();
    await expect(filterChip(page, 'Last year')).toBeVisible();
    const year = page.getByRole('combobox', {name: 'Year', exact: true});
    await expect(year).toHaveText(String(lastYear));
    await year.click();
    const pickedYear = page.getByRole('option', {name: String(lastYear), exact: true});
    await expect(pickedYear).toHaveAttribute('data-state', 'checked');
    await expect.poll(() => rowTint(pickedYear)).toBe('selection-hover');
  });

  test('under Custom, moves the calendar to another year and month from their lists', async ({
    page,
  }) => {
    await page.goto(`/transactions?date=${dateParam(`${lastYear}-01-10`, `${lastYear}-01-20`)}`);
    await dateRanges(page);
    await page.getByRole('combobox', {name: 'Year', exact: true}).click();
    await page.getByRole('option', {name: String(targetYear), exact: true}).click();
    await page.getByRole('combobox', {name: 'Month', exact: true}).click();
    await page.getByRole('option', {name: 'March', exact: true}).click();
    await expect(page.getByText(`March ${targetYear}`, {exact: true})).toBeAttached();
  });

  test('under Custom, picks the first and last day of a range from the calendar, and keeps it when the panel closes and opens again', async ({
    page,
  }) => {
    await page.goto(`/transactions?date=${dateParam(`${march}-25`, `${march}-28`)}`);
    await dateRanges(page);
    await page.getByRole('gridcell', {name: '10', exact: true}).click();
    await page.getByRole('gridcell', {name: '20', exact: true}).click();
    const dayCell = (day: string) =>
      page.getByRole('gridcell', {name: day, exact: true}).locator('..');
    await expect.poll(() => rowTint(dayCell('15'))).toBe('selection');
    expect(await rowTint(dayCell('25'))).toBe('none');
    await expect(filterChip(page, `10 Mar ${targetYear} – 20 Mar ${targetYear}`)).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(filterPanel(page).root).toHaveCount(0);
    const reopened = await dateRanges(page);
    await expect(reopened.checked).toHaveText(['Custom']);
    await expect(reopened.calendar).toBeVisible();
    await expect.poll(() => rowTint(dayCell('15'))).toBe('selection');
    expect(await rowTint(dayCell('25'))).toBe('none');
    await expect(filterChip(page, `10 Mar ${targetYear} – 20 Mar ${targetYear}`)).toBeVisible();
  });

  test('opens a custom range under Custom, clears it from the calendar, and leaves Custom for a ready-made range', async ({
    page,
  }) => {
    await page.goto(`/transactions?date=${dateParam(`${march}-10`, `${march}-20`)}`);
    const {range, checked, calendar} = await dateRanges(page);
    await expect(checked).toHaveText(['Custom']);
    await expect(calendar).toBeVisible();

    await page.getByRole('gridcell', {name: '10', exact: true}).click();
    await expect(page).not.toHaveURL(/date=/);
    await expect(calendar).toBeVisible();
    await expect(checked).toHaveText(['Custom']);

    await range('This month').click();
    await expect(checked).toHaveText(['This month']);
    await expect(calendar).toHaveCount(0);
  });
});

test('filters by one category, then several, each kept in the address with the picked ones tinted', async ({
  page,
  bankData,
}) => {
  await bankData({accounts: [{transactions: CATEGORIZED}]});
  await page.goto('/transactions');
  const shop = transactionRow(page, COFFEE);
  const salary = transactionRow(page, 'Salary');

  const filters = await filterPanel(page).open('Categories');
  await expect(filters.getByRole('option')).toHaveCount(22);
  await page.getByRole('option', {name: 'Eating out', exact: true}).click();
  expect(JSON.parse(new URL(page.url()).searchParams.get('categories')!)).toEqual(['EATING_OUT']);
  await expect(shop.root).toBeVisible();
  await expect(salary.root).toBeHidden();

  const shoppingOption = page.getByRole('option', {name: 'Shopping', exact: true});
  await expect(shoppingOption).toHaveAttribute('aria-selected', 'false');
  await shoppingOption.click();
  expect(JSON.parse(new URL(page.url()).searchParams.get('categories')!)).toEqual([
    'EATING_OUT',
    'SHOPPING',
  ]);
  await expect
    .poll(() => rowTint(page.getByRole('option', {name: 'Eating out', exact: true})))
    .toBe('selection');
  expect(await rowTint(page.getByRole('option', {name: 'Groceries', exact: true}))).toBe('none');
  await expect(shop.root).toBeVisible();
  await expect(salary.root).toBeVisible();
  await expect(transactionList(page).rows).toHaveCount(2);
});

test('a typed address with a garbled date and a good category opens the list filtered by the category', async ({
  page,
  bankData,
}) => {
  await bankData({accounts: [{transactions: CATEGORIZED}]});
  await page.goto(
    `/transactions?date=yesterday&categories=${encodeURIComponent(JSON.stringify(['SHOPPING']))}`,
  );
  await expect(transactionRow(page, 'Salary').root).toBeVisible();
  await expect(transactionList(page).rows).toHaveCount(1);
  await expect(filterChip(page, 'Shopping')).toBeVisible();
  await expect(
    page
      .getByRole('list', {name: 'Filters in force'})
      .getByRole('button', {name: /^Remove filter/}),
  ).toHaveCount(1);
});

test('Reset Categories sits outside the scrolling options and clears the picked categories', async ({
  page,
  bankData,
}) => {
  await bankData({accounts: [{transactions: CATEGORIZED}]});
  await page.goto(
    `/transactions?categories=${encodeURIComponent(JSON.stringify(['EATING_OUT', 'SHOPPING']))}`,
  );
  const filters = await filterPanel(page).open('Categories');
  await expect(filterChip(page, 'Eating out, Shopping')).toBeVisible();
  const resetCategories = filters.getByRole('button', {name: 'Reset Categories', exact: true});
  await expect(resetCategories).toBeInViewport();
  expect(
    await resetCategories.evaluate((button) =>
      Boolean(button.closest('[data-radix-scroll-area-viewport]')),
    ),
  ).toBe(false);
  await expect(filters.getByRole('option', {name: 'Reset'})).toHaveCount(0);
  await resetCategories.click();
  await expect(page).not.toHaveURL(/categories=/);
  await expect(resetCategories).toHaveCount(0);
});

test('filters by where a category came from, one source at a time, and its chip clears it', async ({
  page,
  bankData,
}) => {
  await bankData({accounts: [{transactions: CATEGORIZED}]});
  await page.goto('/transactions');
  const shop = transactionRow(page, COFFEE);
  const salary = transactionRow(page, 'Salary');
  const filters = await filterPanel(page).open('Category source');
  await expect(filters.getByRole('option')).toHaveCount(3);
  await page.getByRole('option', {name: 'Manual', exact: true}).click();
  expect(JSON.parse(new URL(page.url()).searchParams.get('categorySources')!)).toEqual(['MANUAL']);
  await expect(transactionList(page).rows).toHaveCount(1);
  await expect(shop.root).toBeVisible();
  await expect(salary.root).toBeHidden();

  await page.getByRole('option', {name: 'Manual', exact: true}).click();
  await page.getByRole('option', {name: 'From your history', exact: true}).click();
  expect(JSON.parse(new URL(page.url()).searchParams.get('categorySources')!)).toEqual(['HISTORY']);
  await expect(transactionList(page).rows).toHaveCount(1);
  await expect(salary.root).toBeVisible();
  await expect(shop.root).toBeHidden();

  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', {name: 'Clear', exact: true})).toHaveCount(0);
  await filterChip(page, 'From your history').click();
  await expect(page).not.toHaveURL(/categorySources=/);
  expect(new URL(page.url()).searchParams.has('categories')).toBe(false);
  await expect(salary.root).toBeVisible();
  await expect(transactionList(page).rows).toHaveCount(4);
});

test.describe('on a phone', () => {
  test.use({viewport: {width: 393, height: 852}});

  test('the sheet lists the filters with touch-sized rows, and Show counts the transactions as Cash flow is picked and reset', async ({
    page,
    bankData,
  }) => {
    await bankData({accounts: [{transactions: CATEGORIZED}]});
    await page.goto('/transactions');
    await filterPanel(page).trigger.click();
    const sheet = filterPanel(page).root;
    await expect(sheet.getByRole('heading', {name: 'Filter and sort', exact: true})).toBeVisible();
    await animationsSettled(sheet);
    const facets = sheet.getByRole('list').getByRole('button');
    await expect(facets).toHaveText([
      'Date',
      'Categories',
      'Merchant',
      'Amount',
      'Cash flow',
      'Tags',
      'Category source',
      'Newest first',
    ]);
    const show = sheet.getByRole('button', {name: /^Show \d+ transactions?$/});
    await expect(show).toHaveText('Show 4 transactions');
    await filterPanel(page).open('Cash flow');
    await sheet.getByRole('option', {name: 'Income', exact: true}).click();
    await expect(show).toHaveText('Show 1 transaction');
    await sheet.getByRole('button', {name: 'Reset Cash flow', exact: true}).click();
    await expect(show).toHaveText('Show 4 transactions');
    await sheet.getByRole('button', {name: 'Back to filters'}).click();
    for (const facet of await facets.all())
      expect((await boxOf(facet)).height).toBeGreaterThanOrEqual(44);
  });

  test('Categories in the sheet fits within 85% of the screen and picks several, named on its row', async ({
    page,
    bankData,
  }) => {
    await bankData({accounts: [{transactions: CATEGORIZED}]});
    await page.goto('/transactions');
    await filterPanel(page).trigger.click();
    const sheet = filterPanel(page).root;
    await animationsSettled(sheet);
    const facets = sheet.getByRole('list').getByRole('button');
    await facets.filter({hasText: 'Categories'}).click();
    await expect(sheet.getByRole('heading', {name: 'Categories', exact: true})).toBeVisible();
    await animationsSettled(sheet);
    expect((await boxOf(sheet)).height).toBeLessThanOrEqual(852 * 0.85 + 1);
    const groceries = sheet.getByRole('option', {name: 'Groceries', exact: true});
    expect((await boxOf(groceries)).height).toBeGreaterThanOrEqual(44);
    await groceries.click();
    expect(JSON.parse(new URL(page.url()).searchParams.get('categories')!)).toEqual(['GROCERIES']);
    await sheet.getByRole('option', {name: 'Shopping', exact: true}).click();
    expect(JSON.parse(new URL(page.url()).searchParams.get('categories')!)).toEqual([
      'GROCERIES',
      'SHOPPING',
    ]);
    await sheet.getByRole('button', {name: 'Back to filters'}).click();
    await expect(facets.filter({hasText: 'Categories'})).toContainText('Groceries +1');
  });

  test('Category source in the sheet shows Reset only once picked, outside the scrolling options, and Reset clears it and keeps the picked categories', async ({
    page,
    bankData,
  }) => {
    await bankData({accounts: [{transactions: CATEGORIZED}]});
    await page.goto(
      `/transactions?categories=${encodeURIComponent(JSON.stringify(['GROCERIES', 'SHOPPING']))}`,
    );
    await filterPanel(page).trigger.click();
    const sheet = filterPanel(page).root;
    await animationsSettled(sheet);
    await expect(sheet.getByRole('button', {name: /^Reset /})).toHaveCount(0);
    await filterPanel(page).open('Category source');
    const resetSource = sheet.getByRole('button', {name: 'Reset Category source', exact: true});
    await expect(resetSource).toHaveCount(0);
    await sheet.getByRole('option', {name: 'Manual', exact: true}).click();
    expect(JSON.parse(new URL(page.url()).searchParams.get('categorySources')!)).toEqual([
      'MANUAL',
    ]);
    await expect(resetSource).toBeInViewport();
    expect(
      await resetSource.evaluate((button) =>
        Boolean(button.closest('[data-radix-scroll-area-viewport]')),
      ),
    ).toBe(false);
    await resetSource.click();
    await expect(page).not.toHaveURL(/categorySources=/);
    expect(JSON.parse(new URL(page.url()).searchParams.get('categories')!)).toEqual([
      'GROCERIES',
      'SHOPPING',
    ]);
    await expect(resetSource).toHaveCount(0);
    await sheet.getByRole('option', {name: 'Manual', exact: true}).click();
    await expect(page).toHaveURL(/categorySources=/);
  });

  const CATEGORY_FILTERS = `/transactions?categories=${encodeURIComponent(JSON.stringify(['GROCERIES', 'SHOPPING']))}&categorySources=${encodeURIComponent(JSON.stringify(['MANUAL']))}`;

  test('Reset Date clears a picked date and keeps the other filters in force', async ({
    page,
    bankData,
  }) => {
    await bankData({accounts: [{transactions: CATEGORIZED}]});
    await page.goto(CATEGORY_FILTERS);
    const sheet = filterPanel(page).root;
    await filterPanel(page).open('Date');
    await sheet.getByRole('radio', {name: 'This month', exact: true}).click();
    await expect(page).toHaveURL(/[?&]date=/);
    await sheet.getByRole('button', {name: 'Reset Date', exact: true}).click();
    await expect(page).not.toHaveURL(/[?&]date=/);
    await filterPanel(page).close();
    await expect(
      page
        .getByRole('list', {name: 'Filters in force'})
        .getByRole('button', {name: /^Remove filter/}),
    ).toHaveCount(2);
  });

  test('Clear removes every filter in force', async ({page, bankData}) => {
    await bankData({accounts: [{transactions: CATEGORIZED}]});
    await page.goto(CATEGORY_FILTERS);
    await expect(
      page
        .getByRole('list', {name: 'Filters in force'})
        .getByRole('button', {name: /^Remove filter/}),
    ).toHaveCount(2);
    await page.getByRole('button', {name: 'Clear', exact: true}).click();
    await expect(page).not.toHaveURL(/categorySources=/);
    expect(new URL(page.url()).searchParams.has('categories')).toBe(false);
    await expect(transactionRow(page, 'Salary').root).toBeVisible();
  });
});

test('at 320px, a booking date range picked in the calendar stays within the screen', async ({
  page,
  bankData,
}) => {
  await bankData({accounts: [{transactions: [coffee()]}]});
  await page.setViewportSize({width: 320, height: 852});
  await page.goto('/transactions');

  const sheet = await filterPanel(page).open('Date');
  await sheet.getByRole('radio', {name: 'Custom', exact: true}).click();
  await sheet.getByRole('button', {name: 'Go to previous month'}).click();
  await sheet.getByRole('gridcell', {name: '10', exact: true}).click();
  await sheet.getByRole('gridcell', {name: '11', exact: true}).click();

  const calendar = sheet.getByRole('grid');
  expect(await calendar.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
    true,
  );
  const box = await boxOf(calendar);
  expect(box.x + box.width).toBeLessThanOrEqual(320);
  await sheet.getByRole('button', {name: 'Back to filters'}).click();
  await expect(sheet.getByRole('button', {name: /^Date/})).not.toHaveText('Date');
  await expectNoHorizontalOverflow(page);
});
