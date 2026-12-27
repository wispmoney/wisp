import type {Page} from '@playwright/test';
import type {BankTransactionTotals, ErrorResponse, TestBankTransactionInput} from '@wisp/contracts';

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
import {
  animationsSettled,
  atDoubleText,
  atLargeText,
  atUsualText,
  boxOf,
  expectNoHorizontalOverflow,
  isInScroller,
  layoutShifts,
} from '../../utils/layout';
import {refocus} from '../../utils/saved-data';
import {watchSteps} from '../../utils/steps';
import {countAfterToasts} from '../../utils/toasts';
import {editChip, filterChip} from '../../utils/transaction-filters';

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
  await expect(details.field('Type')).toContainText('Currency exchange');
  await expect(details.field('In totals')).toContainText('Currency exchange');
  await expect(details.category).toHaveCount(0);
  await details.bankDetails.click();
  await expect(details.bankFact('Original description')).toHaveText('Exchanged to GBP');
  await expect(details.bankFact('Exchange rate')).toHaveCount(0);
  await details.close.click();

  const filters = filterPanel(page);
  const activity = filters.choice('Currency exchange');
  await filters.open('Type');
  await expect(activity).toHaveAttribute('aria-pressed', 'false');
  await activity.click();
  await expect(activity).toHaveAttribute('aria-pressed', 'true');
  await filters.close();
  await expect(list.rows).toHaveCount(2);
  await expect(exchange.root).toBeVisible();
  await expect(filterChip(page, 'Currency exchange')).toBeVisible();

  await page.goBack();
  await expect(list.chips).toHaveCount(0);
  await expect(transactionRow(page, COFFEE).root).toBeVisible();

  await page.setViewportSize({width: 393, height: 852});
  await page.goto('/transactions');
  await filters.open('Type');
  await activity.click();
  await filters.close();
  await expect(list.rows).toHaveCount(2);
  await expect(exchange.line).toHaveText(/^Currency exchange/);
});

for (const {accounts, kind} of [
  {kind: 'one account', accounts: [{transactions: [coffee()]}]},
  {
    kind: 'one active account beside an account the bank no longer reports',
    accounts: [{transactions: [coffee()]}, {isActive: false, transactions: [coffee()]}],
  },
]) {
  test(`with ${kind}, the filters offer no Account filter`, async ({page, bankData}) => {
    await bankData({accounts});
    await page.goto('/transactions');
    const {trigger, facet} = filterPanel(page);
    await trigger.click();
    await expect(facet('Type')).toBeVisible();
    await expect(facet('Account')).toHaveCount(0);
  });
}

test('says in the filters when bank accounts cannot be loaded and how long to wait, through a refetch, and loads them on Try again', async ({
  page,
  bankData,
}) => {
  await bankData({
    accounts: [
      {alias: 'Daily spending', transactions: [coffee()]},
      {alias: 'Secondary spending', transactions: []},
    ],
  });
  let available = false;
  await routeBankConnectionsApi(page, async (route) => {
    if (available) return route.fallback();
    await fulfillJson<ErrorResponse>(route, TOO_MANY_REQUESTS, 429);
  });

  await page.goto('/transactions');
  const filters = await filterPanel(page).open('Account');
  const alert = filters.getByRole('alert');
  await expect(alert.getByRole('heading')).toHaveText("Couldn't load bank accounts");
  await expect(alert).toContainText('Too many requests. Try again in about 30 seconds.');
  await expect(filters.getByText(/^429 · \d{2}:\d{2}$/)).toBeVisible();
  expect(await countAfterToasts(page, page.getByText(/Too many requests/))).toBe(1);

  const releaseRefetch = await holdRequests(page, `${API_URL}/bank-connections`);
  try {
    await refocus(page);
    await expect.poll(() => releaseRefetch.held.length).toBe(1);
    await expect(alert).toContainText('Too many requests. Try again in about 30 seconds.');
    await expect(filters.getByText(/^429 · \d{2}:\d{2}$/)).toBeVisible();

    available = true;
    await filters.getByRole('button', {name: 'Try again'}).press('Enter');
    const retrying = filters.getByRole('button', {name: 'Trying again…'});
    await expect(retrying).toBeDisabled();
    await expect(retrying).toBeFocused();
  } finally {
    releaseRefetch();
  }
  await expect(filters.getByRole('button', {name: /Daily spending/})).toBeFocused();
});

test('filters by bank account and by a booking day typed as its first and last date', async ({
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
        name: 'A. Example',
        details: 'Joint savings',
        transactions: [{amount: '-8.00', bookingDate: '2026-08-24', description: 'Other purchase'}],
      },
    ],
  });
  await page.goto('/transactions');

  await filterPanel(page).open('Account');
  const joint = filterPanel(page).choice('Joint savings');
  await joint.click();
  await filterPanel(page).close();
  await expect(filterChip(page, 'Joint savings')).toBeVisible();
  await expect(transactionRow(page, COFFEE).root).toBeHidden();
  await expect(transactionRow(page, 'Other purchase').root).toBeVisible();

  await filterPanel(page).open('Account');
  await joint.click();
  const daily = filterPanel(page).root.getByRole('button', {name: /Daily spending/});
  await daily.click();
  await expect(daily).toHaveAttribute('aria-pressed', 'true');
  await filterPanel(page).close();
  await expect(page).toHaveURL(/bankAccountIds/);
  await expect(transactionRow(page, COFFEE).root).toBeVisible();
  await expect(transactionRow(page, 'Other purchase').root).toBeHidden();

  const layer = await filterPanel(page).open('Dates');
  await layer.getByLabel('From').fill('2026-08-24');
  await layer.getByLabel('To').fill('2026-08-24');
  await filterPanel(page).close();

  await expect(filterChip(page, '24 Aug 2026')).toBeVisible();
  await expect(page).toHaveURL(/[?&]date=/);
  await expect(transactionRow(page, COFFEE).root).toBeVisible();
  await expect(transactionRow(page, 'Provider purchase').root).toBeHidden();
});

test.describe('the date range filter', () => {
  test.use({viewport: {width: 1280, height: 720}, timezoneId: 'Europe/Amsterdam'});

  const TODAY = new Date('2026-11-18T12:00:00+01:00');
  const dateParam = (from: string, to: string) => encodeURIComponent(JSON.stringify({from, to}));
  const openDates = async (page: Page, scope: string) => {
    const layer = filterPanel(page);
    if (scope === 'All time') await layer.open('Dates');
    else await editChip(page, scope, 'dates').click();
    await layer.heading('Dates').waitFor();
    return {
      ...layer,
      ranges: layer.root.locator('[aria-pressed]'),
      picked: layer.root.getByRole('button', {pressed: true}),
      from: layer.root.getByLabel('From'),
      to: layer.root.getByLabel('To'),
    };
  };

  test.beforeEach(async ({page, bankData}) => {
    await page.clock.setFixedTime(TODAY);
    await bankData({
      accounts: [
        {
          transactions: [
            coffee(),
            {amount: '-12.50', bookingDate: '2026-08-17', description: 'Provider purchase'},
          ],
        },
      ],
    });
  });

  test('picks a ready-made date range in Filters, and its chip names the range, counts on the Filters button and removes it', async ({
    page,
  }) => {
    await page.goto('/transactions');
    const dates = await openDates(page, 'All time');
    await expect(dates.ranges).toHaveText([
      'All time',
      'This week',
      'Last week',
      'This month',
      'Last month',
      'Last 30 days',
      'This year',
      'Last year',
      'Last 365 days',
    ]);
    await expect(dates.picked).toHaveText(['All time']);
    await expect(dates.from).toHaveValue('');

    await dates.choice('Last year').click();
    await expect(dates.picked).toHaveText(['Last year']);
    await expect(dates.from).toHaveValue('2025-01-01');
    await expect(dates.to).toHaveValue('2025-12-31');
    await expect(page).not.toHaveURL(/[?&]date=/);
    await dates.close();
    await expect(page).toHaveURL(/[?&]date=/);
    expect(JSON.parse(new URL(page.url()).searchParams.get('date')!)).toEqual({
      from: '2025-01-01',
      to: '2025-12-31',
    });
    await expect(page.getByRole('button', {name: 'Filters · 1', exact: true})).toBeVisible();
    await filterChip(page, 'Last year').click();
    await expect(page).not.toHaveURL(/[?&]date=/);
    await expect(transactionList(page).chips).toHaveCount(0);
    await expect(page.getByRole('button', {name: 'Filters', exact: true})).toBeFocused();
  });

  test('opens on the ready-made range in force, and typing a date leaves it for a range of its own', async ({
    page,
  }) => {
    await page.goto(`/transactions?date=${dateParam('2025-01-01', '2025-12-31')}`);
    const dates = await openDates(page, 'Last year');
    await expect(dates.back).toHaveCount(0);
    await expect(dates.picked).toHaveText(['Last year']);

    await dates.from.fill('2025-03-10');
    await expect(dates.picked).toHaveCount(0);
    await expect(dates.to).toHaveValue('2025-12-31');
    await dates.close();
    await expect(filterChip(page, '10 Mar 2025 – 31 Dec 2025')).toBeVisible();
  });

  test('a range that cannot be searched says why and holds Show until it is whole again', async ({
    page,
  }) => {
    await page.goto(`/transactions?date=${dateParam('2025-01-01', '2025-12-31')}`);
    const dates = await openDates(page, 'Last year');
    const error = 'The start date is after the end date.';
    await dates.from.fill('2026-08-20');
    await expect(dates.to).toHaveAccessibleDescription(error);
    await expect(dates.root.getByRole('alert').filter({hasText: error})).toHaveCount(1);
    await expect(dates.show).toBeDisabled();
    await dates.to.fill('12026-08-24');
    const wrongYear = 'Enter a year with 4 digits.';
    await expect(dates.to).toHaveAccessibleDescription(wrongYear);
    await expect(dates.show).toBeDisabled();
    await dates.to.fill('2026-08-24');
    await dates.from.fill('12026-08-20');
    await expect(dates.from).toHaveAccessibleDescription(wrongYear);
    await expect(dates.from).toHaveAttribute('aria-invalid', 'true');
    await expect(dates.to).not.toHaveAttribute('aria-invalid', 'true');
    await expect(dates.show).toBeDisabled();
    await dates.from.fill('2026-08-20');
    await expect(dates.root.getByText(error)).toHaveCount(0);
    await dates.close();
    await expect(filterChip(page, '20 Aug 2026 – 24 Aug 2026')).toBeVisible();
    await expect(transactionRow(page, COFFEE).root).toBeVisible();
    await expect(transactionRow(page, 'Provider purchase').root).toBeHidden();
  });

  test('types the first and last day of a range, and keeps it when the pop-up closes and opens again', async ({
    page,
  }) => {
    await page.goto(`/transactions?date=${dateParam('2026-03-25', '2026-03-28')}`);
    const dates = await openDates(page, '25 Mar 2026 – 28 Mar 2026');
    await expect(dates.from).toHaveValue('2026-03-25');
    await expect(dates.to).toHaveValue('2026-03-28');
    await dates.from.fill('2026-03-10');
    await dates.to.fill('2026-03-20');
    await dates.close();

    const reopened = await openDates(page, '10 Mar 2026 – 20 Mar 2026');
    await expect(reopened.picked).toHaveCount(0);
    await expect(reopened.from).toHaveValue('2026-03-10');
    await expect(reopened.to).toHaveValue('2026-03-20');
  });

  test('Reset clears a typed range, and All time or a ready-made range replaces it', async ({
    page,
  }) => {
    await page.goto(`/transactions?date=${dateParam('2026-03-10', '2026-03-20')}`);
    const dates = await openDates(page, '10 Mar 2026 – 20 Mar 2026');
    await dates.choice('This month').click();
    await expect(dates.picked).toHaveText(['This month']);
    await expect(dates.from).toHaveValue('2026-11-01');
    await dates.choice('All time').click();
    await expect(dates.from).toHaveValue('');
    await expect(dates.to).toHaveValue('');
    await dates.close();
    await expect(page).not.toHaveURL(/date=/);

    await page.goBack();
    await openDates(page, '10 Mar 2026 – 20 Mar 2026');
    await dates.reset.click();
    await dates.close();
    await expect(page).not.toHaveURL(/date=/);
    await expect(dates.trigger).toBeFocused();
    await expect(transactionList(page).chips).toHaveCount(0);
  });
});

const categoriesIn = (page: Page) =>
  JSON.parse(new URL(page.url()).searchParams.get('categories')!) as string[];
const sourcesIn = (page: Page) =>
  JSON.parse(new URL(page.url()).searchParams.get('categorySources')!) as string[];

test('filters by several categories found by search, then by one, each kept in the address', async ({
  page,
  bankData,
}) => {
  await bankData({accounts: [{transactions: CATEGORIZED}]});
  await page.goto('/transactions');
  const shop = transactionRow(page, COFFEE);
  const salary = transactionRow(page, 'Salary');

  const layer = filterPanel(page);
  await layer.open('Category');
  const options = layer.root.getByRole('option');
  const find = layer.root.getByRole('combobox', {name: 'Find category'});
  await expect(options).toHaveCount(22);
  await find.fill('eat');
  await expect(options).toHaveText(['Eating out']);
  await options.click();
  await find.fill('');
  await expect(layer.option('Shopping')).toHaveAttribute('aria-selected', 'false');
  await layer.option('Shopping').click();
  await expect(layer.root.getByRole('option', {selected: true})).toHaveText([
    'Eating out',
    'Shopping',
  ]);
  await expect(page).not.toHaveURL(/categories=/);
  await layer.close();
  expect(categoriesIn(page)).toEqual(['EATING_OUT', 'SHOPPING']);
  await expect(transactionList(page).rows).toHaveCount(2);
  await expect(shop.root).toBeVisible();
  await expect(salary.root).toBeVisible();

  await page
    .getByRole('button', {
      name: 'Eating out +1, edit category',
      description: 'Eating out, Shopping',
    })
    .click();
  await layer.option('Shopping').click();
  await layer.close();
  expect(categoriesIn(page)).toEqual(['EATING_OUT']);
  await expect(shop.root).toBeVisible();
  await expect(salary.root).toBeHidden();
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
  await expect(transactionList(page).chips).toHaveCount(1);
});

const inScroller = (button: Element) => {
  for (let node = button.parentElement; node; node = node.parentElement)
    if (/(auto|scroll)/.test(getComputedStyle(node).overflowY)) return true;
  return false;
};

test('Reset sits outside the scrolling options and clears the picked categories', async ({
  page,
  bankData,
}) => {
  await bankData({accounts: [{transactions: CATEGORIZED}]});
  await page.goto(
    `/transactions?categories=${encodeURIComponent(JSON.stringify(['EATING_OUT', 'SHOPPING']))}`,
  );
  await expect(filterChip(page, 'Eating out, Shopping')).toBeVisible();
  const {open, reset, root, close} = filterPanel(page);
  await open('Category');
  await expect(reset).toBeInViewport();
  expect(await reset.evaluate(inScroller)).toBe(false);
  await expect(root.getByRole('option', {name: 'Reset'})).toHaveCount(0);
  await expect(root.getByRole('option', {selected: true})).toHaveCount(2);
  await reset.click();
  await expect(root.getByRole('option', {selected: true})).toHaveCount(0);
  await close();
  await expect(page).not.toHaveURL(/categories=/);
  await expect(transactionList(page).chips).toHaveCount(0);
});

test('filters by where a category came from, one source at a time, and its chip clears it', async ({
  page,
  bankData,
}) => {
  await bankData({accounts: [{transactions: CATEGORIZED}]});
  await page.goto('/transactions');
  const list = transactionList(page);
  const shop = transactionRow(page, COFFEE);
  const salary = transactionRow(page, 'Salary');
  const {open, choice, root, close} = filterPanel(page);
  await open('Category source');
  await expect(root.locator('[aria-pressed]')).toHaveText([
    'Suggested by AI',
    'From your history',
    'Manual',
  ]);
  await choice('Manual').click();
  await close();
  expect(sourcesIn(page)).toEqual(['MANUAL']);
  await expect(list.rows).toHaveCount(1);
  await expect(shop.root).toBeVisible();
  await expect(salary.root).toBeHidden();

  await page.getByRole('button', {name: 'Manual, edit category source'}).click();
  await choice('Manual').click();
  await choice('From your history').click();
  await close();
  expect(sourcesIn(page)).toEqual(['HISTORY']);
  await expect(list.rows).toHaveCount(1);
  await expect(salary.root).toBeVisible();
  await expect(shop.root).toBeHidden();

  await expect(list.clearAll).toHaveCount(0);
  await filterChip(page, 'From your history').click();
  await expect(page).not.toHaveURL(/categorySources=/);
  expect(new URL(page.url()).searchParams.has('categories')).toBe(false);
  await expect(salary.root).toBeVisible();
  await expect(list.rows).toHaveCount(4);
});

test.describe('on a phone', () => {
  test.use({viewport: {width: 393, height: 852}});

  test('the sheet lists the filters with touch-sized rows, and Show counts the transactions as Type is picked and reset', async ({
    page,
    bankData,
  }) => {
    await bankData({accounts: [{transactions: CATEGORIZED}]});
    await page.goto('/transactions');
    const sheet = filterPanel(page);
    await sheet.trigger.click();
    await expect(sheet.heading('Filters')).toBeVisible();
    await animationsSettled(sheet.root);
    await expect(sheet.facets).toHaveText([
      'DatesAll time',
      'MerchantAny',
      'CategoryAny',
      'AmountAny',
      'TypeAll',
      'TagsAny',
      'Category sourceAny',
    ]);
    for (const facet of await sheet.facets.all())
      expect((await boxOf(facet)).height).toBeGreaterThanOrEqual(44);
    await expect(sheet.show).toHaveText('Show 4 transactions');
    await sheet.open('Type');
    await sheet.choice('Income').click();
    await expect(sheet.show).toHaveText('Show 1 transaction');
    await sheet.reset.click();
    await expect(sheet.show).toHaveText('Show 4 transactions');
    await expect(sheet.choice('Income')).toHaveAttribute('aria-pressed', 'false');
  });

  test('Category in the sheet fits the screen and picks several, named on its row', async ({
    page,
    bankData,
  }) => {
    await bankData({accounts: [{transactions: CATEGORIZED}]});
    await page.goto('/transactions');
    const sheet = filterPanel(page);
    await sheet.open('Category');
    await animationsSettled(sheet.root);
    const box = await boxOf(sheet.root);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(852);
    expect((await boxOf(sheet.option('Groceries'))).height).toBeGreaterThanOrEqual(44);
    await sheet.option('Groceries').click();
    await sheet.option('Shopping').click();
    await sheet.back.click();
    await expect(sheet.facet('Category')).toHaveText('CategoryGroceries +1');
    await sheet.close();
    expect(categoriesIn(page)).toEqual(['GROCERIES', 'SHOPPING']);
    await expectNoHorizontalOverflow(page);
  });

  test('a filter opens at its top from a scrolled sheet, and Back returns to where the sheet was', async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width: 390, height: 310});
    await bankData({accounts: [{transactions: CATEGORIZED}]});
    await page.goto('/transactions');
    const sheet = filterPanel(page);
    await sheet.trigger.click();
    await animationsSettled(sheet.root);
    const start = await boxOf(sheet.facet('Category'));
    await sheet.facets.first().hover();
    await page.mouse.wheel(0, 70);
    const place = async () => (await boxOf(sheet.facet('Category'))).y;
    await expect.poll(place).toBe(start.y - 70);
    const seen = await watchSteps(sheet.root);
    await sheet.facet('Category').click();
    await expect(sheet.option('Groceries')).toBeAttached();
    await animationsSettled(sheet.root);
    await expect(sheet.root.getByRole('option').first()).toBeInViewport({ratio: 0.9});
    await sheet.back.click();
    await animationsSettled(sheet.root);
    expect(await place()).toBe(start.y - 70);
    expect(await seen()).toEqual({from: ['right', 'left'], most: 1});
  });

  test('Reset in Category source, outside the scrolling options, clears it and keeps the picked categories', async ({
    page,
    bankData,
  }) => {
    await bankData({accounts: [{transactions: CATEGORIZED}]});
    await page.goto(
      `/transactions?categories=${encodeURIComponent(JSON.stringify(['GROCERIES', 'SHOPPING']))}`,
    );
    const sheet = filterPanel(page);
    await sheet.open('Category source');
    await sheet.choice('Manual').click();
    await expect(sheet.choice('Manual')).toHaveAttribute('aria-pressed', 'true');
    await animationsSettled(sheet.root);
    await expect(sheet.reset).toBeInViewport();
    expect(await sheet.reset.evaluate(inScroller)).toBe(false);
    await sheet.reset.click();
    await expect(sheet.choice('Manual')).toHaveAttribute('aria-pressed', 'false');
    await sheet.back.click();
    await expect(sheet.facet('Category source')).toHaveText('Category sourceAny');
    await expect(sheet.facet('Category')).toHaveText('CategoryGroceries +1');
    await sheet.open('Category source');
    await sheet.choice('Manual').click();
    await sheet.close();
    expect(sourcesIn(page)).toEqual(['MANUAL']);
    expect(categoriesIn(page)).toEqual(['GROCERIES', 'SHOPPING']);
  });

  const CATEGORY_FILTERS = `/transactions?categories=${encodeURIComponent(JSON.stringify(['GROCERIES', 'SHOPPING']))}&categorySources=${encodeURIComponent(JSON.stringify(['MANUAL']))}`;

  test('Reset in Dates clears a picked date and keeps the other filters in force', async ({
    page,
    bankData,
  }) => {
    await bankData({accounts: [{transactions: CATEGORIZED}]});
    await page.goto(CATEGORY_FILTERS);
    const sheet = filterPanel(page);
    await sheet.open('Dates');
    await sheet.choice('This month').click();
    await sheet.close();
    await expect(page).toHaveURL(/[?&]date=/);
    await sheet.open('Dates');
    await sheet.reset.click();
    await sheet.close();
    await expect(page).not.toHaveURL(/[?&]date=/);
    await expect(transactionList(page).chips).toHaveText(['Groceries +1', 'Manual']);
  });

  test('Reset on the list of filters clears every pick, and only what is picked after it applies', async ({
    page,
    bankData,
  }) => {
    await bankData({accounts: [{transactions: CATEGORIZED}]});
    await page.goto(CATEGORY_FILTERS);
    const sheet = filterPanel(page);
    await sheet.trigger.click();
    await expect(sheet.facet('Category')).toHaveText('CategoryGroceries +1');
    await sheet.reset.click();
    await expect(sheet.show).toHaveText('Show 4 transactions');
    await expect(sheet.facet('Category')).toHaveText('CategoryAny');
    await sheet.open('Type');
    await sheet.choice('Spending').click();
    await sheet.close();
    await expect(page).toHaveURL(/cashFlows=/);
    await expect(page).not.toHaveURL(/categories=|categorySources=/);
    await expect(transactionList(page).chips).toHaveText(['Spending']);
  });

  test('Clear all removes every filter in force', async ({page, bankData}) => {
    await bankData({accounts: [{transactions: CATEGORIZED}]});
    await page.goto(CATEGORY_FILTERS);
    const {chips, clearAll} = transactionList(page);
    await expect(chips).toHaveCount(2);
    await clearAll.click();
    await expect(page).not.toHaveURL(/categorySources=/);
    expect(new URL(page.url()).searchParams.has('categories')).toBe(false);
    await expect(transactionRow(page, 'Salary').root).toBeVisible();
  });
});

for (const [text, at] of [
  ['100%', atUsualText],
  ['150%', atLargeText],
  ['200%', atDoubleText],
] as const)
  test(`at ${text} text, the button that shows the transactions keeps its height inside the sheet as its count loads and changes, at every width`, async ({
    page,
    bankData,
  }) => {
    test.slow();
    await bankData({accounts: [{transactions: [coffee()]}]});
    await page.goto('/transactions');
    await expect(transactionList(page).rows).toHaveCount(1);
    let count = 0;
    const answer = await holdRequests(page, '**/bank-transactions/totals?*', {
      then: (route) =>
        fulfillJson<BankTransactionTotals>(route, {
          baseCurrency: 'EUR',
          spending: '0.00',
          income: '0.00',
          net: '0.00',
          count,
          excluded: {missingBaseAmount: 0},
        }),
    });
    const {open, root, show} = filterPanel(page);
    const types = root.locator('[aria-pressed]');
    const heights = async () => {
      const found: Record<string, number> = {};
      await at(page, async () => {
        for (const width of [320, 360, 390, 430, 1000, 1440]) {
          await page.setViewportSize({width, height: 900});
          await animationsSettled(root);
          const [button, sheet] = [await boxOf(show), await boxOf(root)];
          expect(button.x + button.width, `${width}px`).toBeLessThan(sheet.x + sheet.width);
          found[`${width}px`] = button.height;
        }
      });
      return found;
    };
    let loading: Record<string, number>;
    try {
      await open('Type');
      await types.nth(0).click();
      await expect(show).toHaveText('Show transactions');
      loading = await heights();
    } finally {
      answer();
    }
    await expect(show).toHaveText('Show 0 transactions');
    expect(await heights()).toEqual(loading);
    for (const [index, [next, label]] of (
      [
        [1, 'Show 1 transaction'],
        [7, 'Show 7 transactions'],
        [123, 'Show 123 transactions'],
        [12_345, 'Show 12,345 transactions'],
      ] as const
    ).entries()) {
      count = next;
      await types.nth(index + 1).click();
      await expect(show).toHaveText(label);
      expect(await heights(), label).toEqual(loading);
    }
  });

test('at 320px, a booking date range typed in Dates stays within the screen', async ({
  page,
  bankData,
}) => {
  await bankData({accounts: [{transactions: [coffee()]}]});
  await page.setViewportSize({width: 320, height: 852});
  await page.goto('/transactions');

  const {open, root, back, facet} = filterPanel(page);
  await open('Dates');
  await root.getByLabel('From').fill('2026-08-01');
  await root.getByLabel('To').fill('2026-08-31');
  await expectNoHorizontalOverflow(page);
  for (const name of ['From', 'To']) {
    const box = await boxOf(root.getByLabel(name));
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(320);
  }
  const places = () =>
    Promise.all([root, root.getByLabel('From'), root.getByLabel('To')].map((part) => boxOf(part)));
  await animationsSettled(root);
  const before = await places();
  const to = root.getByLabel('To');
  await to.fill('2026-07-01');
  await expect(to).toHaveAttribute('aria-invalid', 'true');
  await expect(to).toHaveAccessibleDescription('The start date is after the end date.');
  expect(layoutShifts(before, await places())).toEqual([]);
  await to.fill('2026-08-31');
  await expect(to).not.toHaveAttribute('aria-invalid');
  await page.setViewportSize({width: 320, height: 568});
  await atLargeText(page, async () => {
    await root.getByLabel('From').fill('2026-09-01');
    const error = root.getByText('The start date is after the end date.');
    await expect.poll(() => isInScroller(error)).toBe(true);
    await root.getByLabel('From').fill('2026-08-01');
  });
  await back.click();
  await expect(facet('Dates')).toHaveText('Dates1 Aug 2026 – 31 Aug 2026');
});
