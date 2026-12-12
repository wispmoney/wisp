import type {Locator, Page} from '@playwright/test';
import type {
  BankTransaction,
  MerchantGroup,
  MerchantGroupPeriods,
  MerchantGroupsResponse,
  MerchantRanking,
} from '@wisp/contracts';

import {BULK_CATEGORY_USER_AUTH_FILE} from '../../constants/auth.constants';
import {createAccount} from '../../data/account.data';
import {createBankTransaction} from '../../data/bank-transaction.data';
import {homeRecurring, mockHistoryEndpoints} from '../../data/home-history.data';
import {recurringLists, recurringSeries} from '../../data/recurring.data';
import {API_URL, expect, test} from '../../fixtures';
import {
  SETTLED_REPORTING_CURRENCY,
  expectFailedPageRetried,
  failLaterPages,
  fulfillJson,
  mockBankConnections,
  mockBankRefresh,
  mockJson,
} from '../../utils/api-mocks';
import {
  animationsSettled,
  boxOf,
  expectNoHorizontalOverflow,
  expectTheme,
  isInScroller,
  pageScroller,
  storeTheme,
} from '../../utils/layout';
import {datedPage} from '../../utils/nearby-route';
import {
  barFills,
  chartBars,
  expectAxisLabelsInside,
  inspectBar,
  panelChart,
  themeColour,
} from '../../utils/panel-chart';
import {countAfterToasts} from '../../utils/toasts';

const isInView = (element: Element) => {
  const box = element.getBoundingClientRect();
  const area = element.closest('[data-radix-scroll-area-viewport]')!.getBoundingClientRect();
  return box.top >= area.top - 1 && box.bottom <= area.bottom + 1;
};

// Every response is synthetic: these checks never read or mutate a shared API stack.
test.use({storageState: {cookies: [], origins: []}, timezoneId: 'Europe/Amsterdam'});

const BRAND = `b_${'1'.repeat(32)}`;
const PERSON = `k_${'2'.repeat(32)}`;
const LONG = `k_${'3'.repeat(32)}`;
const UNBROKEN = `k_${'4'.repeat(32)}`;
const EMPLOYER = `k_${'5'.repeat(32)}`;
const LONG_NAME = 'Example Długoszewska-Przykładowa Catering & Events International Holdings';
const UNBROKEN_NAME = 'ExampleSuperLongMerchantNameWithoutAnySpacesAtAllBV';

const ranking: MerchantRanking = {
  baseCurrency: 'EUR',
  interval: 'month',
  start: '2026-10-01',
  end: '2026-10-31',
  through: '2026-10-18',
  baselinePeriods: [
    '2026-04-01',
    '2026-05-01',
    '2026-06-01',
    '2026-07-01',
    '2026-08-01',
    '2026-09-01',
  ],
  total: 7,
  merchants: [
    {
      id: LONG,
      name: LONG_NAME,
      kind: 'MERCHANT',
      logoUrl: null,
      spent: '123456.78',
      count: 1,
      usual: '0.00',
      change: '123456.78',
    },
    {
      id: BRAND,
      name: 'Example Burger',
      kind: 'BRAND',
      logoUrl: null,
      spent: '64.00',
      count: 5,
      usual: '40.00',
      change: '24.00',
    },
    {
      id: UNBROKEN,
      name: UNBROKEN_NAME,
      kind: 'MERCHANT',
      logoUrl: null,
      spent: '50.00',
      count: 1284,
      usual: '49.00',
      change: '1.00',
    },
    {
      id: PERSON,
      name: 'Alex Example',
      kind: 'MERCHANT',
      logoUrl: null,
      spent: '25.00',
      count: 2,
      usual: '12.00',
      change: '13.00',
    },
    {
      id: `k_${'6'.repeat(32)}`,
      name: 'Jo',
      kind: 'MERCHANT',
      logoUrl: null,
      spent: '0.01',
      count: 1,
      usual: null,
      change: null,
    },
  ],
};

const listItem = (
  id: string,
  name: string,
  spent: string,
  extra: Partial<MerchantGroupsResponse['merchants'][number]> = {},
) => ({
  id,
  name,
  kind: 'MERCHANT' as const,
  logoUrl: null,
  spent,
  received: '0.00',
  count: 3,
  lastDate: '2026-10-12',
  ...extra,
});

const allMerchants = [
  listItem(LONG, LONG_NAME, '123456.78', {count: 1}),
  listItem(BRAND, 'Example Burger', '310.40', {kind: 'BRAND', count: 41}),
  listItem(UNBROKEN, UNBROKEN_NAME, '50.00', {count: 1284}),
  listItem(PERSON, 'Alex Example', '25.00', {received: '20.00'}),
  listItem(EMPLOYER, 'Example Employer', '0.00', {received: '98765.43', lastDate: null}),
];

const burger: MerchantGroup = {
  ...listItem(BRAND, 'Example Burger', '310.40', {
    kind: 'BRAND',
    count: 41,
    lastDate: '2026-10-14',
  }),
  baseCurrency: 'EUR',
  paid: '320.40',
  refunded: '10.00',
  paymentCount: 40,
  averagePayment: '8.01',
  firstDate: '2025-10-20',
  firstPaymentDate: '2025-10-20',
  lastPaymentDate: '2026-10-12',
  excluded: {missingBaseAmount: 2},
  variants: [
    {
      key: 'example burger online ordering platform example city central',
      name: 'Example Burger Online Ordering Platform Example City Central',
      spent: '200.40',
      received: '0.00',
      count: 25,
      lastDate: '2026-10-14',
    },
    {
      key: 'example burger nl',
      name: 'Example Burger NL',
      spent: '110.00',
      received: '0.00',
      count: 16,
      lastDate: '2026-10-12',
    },
  ],
};

/** The same merchant at its worst: an unbreakable name, refunds, money received and statement names that don't break. */
const worstBurger: MerchantGroup = {
  ...burger,
  name: UNBROKEN_NAME,
  spent: '1234567.89',
  paid: '1288888.98',
  refunded: '54321.09',
  received: '98765.43',
  averagePayment: '123456.78',
  variants: [
    ...burger.variants,
    {
      key: 'examplestatementnamewithoutanyspaces',
      name: 'EXAMPLESTATEMENTNAMEWITHOUTANYSPACES/REF/2026-000123456789/EXAMPLECITY',
      spent: '1234257.49',
      received: '98765.43',
      count: 1284,
      lastDate: '2026-10-14',
    },
  ],
};

const burgerPeriods = (interval: MerchantGroupPeriods['interval']): MerchantGroupPeriods => ({
  baseCurrency: 'EUR',
  interval,
  periods:
    interval === 'year'
      ? [
          {
            start: '2025-01-01',
            end: '2025-12-31',
            complete: true,
            spent: '60.00',
            received: '0.00',
            count: 7,
          },
          {
            start: '2026-01-01',
            end: '2026-10-18',
            complete: false,
            spent: '250.40',
            received: '0.00',
            count: 34,
          },
        ]
      : [
          {
            start: '2026-08-01',
            end: '2026-08-31',
            complete: true,
            spent: '40.00',
            received: '0.00',
            count: 5,
          },
          {
            start: '2026-09-01',
            end: '2026-09-30',
            complete: true,
            spent: '0.00',
            received: '0.00',
            count: 0,
          },
          {
            start: '2026-10-01',
            end: '2026-10-18',
            complete: false,
            spent: '30.40',
            received: '0.00',
            count: 4,
          },
        ],
});

function burgerTransaction(index: number, fields: Partial<BankTransaction> = {}): BankTransaction {
  return createBankTransaction({
    id: `00000000-0000-4000-8000-${String(900 + index).padStart(12, '0')}`,
    transactionDate: `2026-10-1${index}`,
    bookingDate: `2026-10-1${index}`,
    valueDate: `2026-10-1${index}`,
    description: `Example Burger NL ${index}`,
    displayDescription: 'Example Burger NL',
    merchantGroupId: BRAND,
    counterpartyName: null,
    amount: '-8.00',
    currency: 'EUR',
    creditDebitIndicator: 'DBIT',
    direction: 'EXPENSE',
    transactionType: 'CARD_PAYMENT',
    transactionStatus: 'BOOK',
    category: 'GROCERIES',
    categoryStatus: 'COMPLETED',
    categorySource: 'AI',
    cashFlowTreatment: 'EXPENSE',
    categoryConfidence: null,
    amountInBaseCurrency: '-8.00',
    baseAmountMethod: 'SAME',
    bankName: 'Example Bank',
    bankCountry: 'NL',
    bankAccountName: 'Example Account Holder',
    bankAccountAlias: 'Example spending account',
    ...fields,
  });
}

async function mockSignedIn(page: Page) {
  await page.clock.setFixedTime(new Date('2026-10-18T12:00:00+02:00'));
  await mockJson(
    page,
    '**/accounts/me',
    createAccount({
      id: '00000000-0000-4000-8000-000000000001',
      name: 'Example Owner',
      email: 'merchants@example.com',
    }),
  );
  await mockBankRefresh(page);
  await mockJson(page, '**/bank-connections/aspsps', []);
  // Insights, where merchants open, reads the history and bills beside them.
  await mockHistoryEndpoints(page);
  await mockJson(page, `${API_URL}/recurring-series/summary?**`, homeRecurring().summary);
  await mockBankConnections(page, [
    {
      id: '00000000-0000-4000-8000-000000000002',
      provider: 'EXAMPLE',
      aspspName: 'Example Bank',
      aspspCountry: 'NL',
      status: 'AUTHORIZED',
      consentValidUntil: '2027-01-01T00:00:00Z',
      lastSyncedAt: '2026-10-18T09:00:00Z',
      lastSuccessfulSyncAt: '2026-10-18T09:00:00Z',
      createdAt: '2026-01-01T00:00:00.000Z',
      lastSyncError: null,
      nextSyncAt: '2026-10-19T09:00:00Z',
      syncStatus: 'SUCCEEDED',
      baseCurrency: 'EUR',
      bankAccounts: [],
    },
  ]);
}

/** The worst merchant's weeks: amounts in the hundreds of thousands, with money received in most. */
const worstWeeks: MerchantGroupPeriods = {
  baseCurrency: 'EUR',
  interval: 'week',
  periods: Array.from({length: 12}, (_, index) => {
    const start = new Date(Date.UTC(2026, 6, 27 + index * 7));
    const end = new Date(start.getTime() + 6 * 86_400_000);
    return {
      start: start.toISOString().slice(0, 10),
      end: index === 11 ? '2026-10-14' : end.toISOString().slice(0, 10),
      complete: index < 11,
      // One week only took money in.
      spent: index === 4 ? '0.00' : (123456.78 + index * 11111.11).toFixed(2),
      received: index % 3 ? (98765.43 - index * 1234.5).toFixed(2) : '0.00',
      count: 100 + index,
    };
  }),
};

async function mockMerchants(page: Page) {
  const requests: URLSearchParams[] = [];
  await page.route(`${API_URL}/merchants/ranking?**`, (route) => {
    const params = new URL(route.request().url()).searchParams;
    requests.push(params);
    const interval = params.get('interval') as MerchantRanking['interval'];
    return fulfillJson(route, {
      ...ranking,
      interval,
      ...(interval === 'year' ? {start: '2026-01-01', end: '2026-12-31'} : {}),
      merchants: ranking.merchants.slice(0, Number(params.get('limit'))),
    });
  });
  await page.route(`${API_URL}/merchants?**`, (route) => {
    const params = new URL(route.request().url()).searchParams;
    requests.push(params);
    const search = params.get('search')?.toLowerCase();
    const matches = allMerchants.filter(
      (item) => !search || item.name.toLowerCase().includes(search),
    );
    const offset = Number(params.get('offset'));
    // Two per page here, so Load more is exercised without fifty fixtures.
    return fulfillJson(route, {
      baseCurrency: 'EUR',
      merchants: matches.slice(offset, offset + 2),
      total: matches.length,
    } satisfies MerchantGroupsResponse);
  });
  await page.route(`${API_URL}/merchants/${BRAND}`, (route) => fulfillJson(route, burger));
  await page.route(`${API_URL}/merchants/${PERSON}`, (route) =>
    fulfillJson(route, {message: 'Merchant not found.'}, 404),
  );
  await page.route(`${API_URL}/merchants/${BRAND}/periods?**`, (route) => {
    const params = new URL(route.request().url()).searchParams;
    requests.push(params);
    return fulfillJson(
      route,
      burgerPeriods(params.get('interval') as MerchantGroupPeriods['interval']),
    );
  });
  await page.route(`${API_URL}/bank-transactions?**`, (route) => {
    const params = new URL(route.request().url()).searchParams;
    requests.push(params);
    return fulfillJson(route, {
      transactions: [
        burgerTransaction(4, {transactionStatus: 'PDNG'}),
        burgerTransaction(2, {amount: '10.00', category: 'REFUND'}),
      ],
      total: 2,
    });
  });
  await page.route(`${API_URL}/bank-transactions/${burgerTransaction(4).id}`, (route) =>
    fulfillJson(route, burgerTransaction(4)),
  );
  return requests;
}

const panel = (page: Page) =>
  page
    .getByRole('complementary', {name: /^Merchants?$/})
    .or(page.getByRole('dialog', {name: /^Merchants?$/}));

for (const viewport of [
  {width: 1280, height: 900},
  {width: 375, height: 812},
]) {
  test(`a month ranks its biggest merchants and opens them in Insights at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await mockSignedIn(page);
    await mockHistoryEndpoints(page);
    const requests = await mockMerchants(page);
    await page.goto('/insights/months/2026-10');

    const card = page
      .getByRole('article', {name: 'October 2026'})
      .getByRole('region', {name: 'Biggest merchants'});
    const rows = card.getByRole('listitem');
    await expect(rows).toHaveCount(Math.min(8, ranking.merchants.length));
    expect(requests.find((params) => params.get('limit') === '8')?.toString()).toBe(
      new URLSearchParams({
        interval: 'month',
        period: '2026-10-01',
        asOf: '2026-10-18',
        limit: '8',
      }).toString(),
    );
    await expect(rows.nth(0)).toContainText(LONG_NAME);
    await expect(rows.nth(0)).toContainText('1 transaction · usually nothing');
    await expect(rows.nth(0)).toContainText('€123,456.78');
    await expect(rows.nth(1)).toContainText('5 transactions · +60% vs usual');
    await expect(rows.nth(2)).toContainText('1,284 transactions · about usual');
    await expect(rows.nth(3)).toContainText('usually €12.00');
    await expect(rows.nth(4)).toHaveText(/^Jo1 transaction€0\.01$/);
    for (const amount of await card.locator('.numeric').all()) {
      expect(await amount.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
        true,
      );
    }
    await expectNoHorizontalOverflow(page);

    await rows.nth(1).getByRole('button').click();
    await expect(page).toHaveURL(`/insights?merchant=${BRAND}`);
    await expect(panel(page).getByRole('heading', {name: 'Example Burger'})).toBeVisible();
    await expect(panel(page).locator('header').getByText('Merchant', {exact: true})).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL('/insights/months/2026-10');
    await expect(card).toBeVisible();
  });
}

test('a page of merchants in a currency changed elsewhere reloads the list instead of mixing currencies', async ({
  page,
}) => {
  await mockSignedIn(page);
  const requests = await mockMerchants(page);
  let settings = SETTLED_REPORTING_CURRENCY;
  await page.route(`${API_URL}/reporting-currency`, (route) => fulfillJson(route, settings));
  let currency = 'EUR';
  await page.route(`${API_URL}/merchants?**`, (route) => {
    const params = new URL(route.request().url()).searchParams;
    requests.push(params);
    const offset = Number(params.get('offset'));
    // Another device switched to USD just before the next page was asked for. Opening
    // the list can read the first page twice, so an earlier switch could restart the list before Load more.
    if (offset > 0) {
      settings = {...settings, currency: 'USD'};
      currency = 'USD';
    }
    return fulfillJson(route, {
      baseCurrency: currency,
      merchants: allMerchants.slice(offset, offset + 2),
      total: allMerchants.length,
    } satisfies MerchantGroupsResponse);
  });
  await page.goto('/insights?merchants=all');
  const all = panel(page).getByRole('region', {name: 'All merchants'});
  await expect(all.getByRole('listitem')).toHaveCount(2);
  await expect(all.getByRole('listitem').first()).toContainText('€');

  const before = requests.length;
  await all.getByRole('button', {name: 'Load more'}).click();

  // The list starts over in USD rather than labelling the EUR page as USD.
  await expect
    .poll(() => requests.slice(before).some((params) => params.get('offset') === '0'))
    .toBe(true);
  await expect(all.getByRole('listitem')).toHaveCount(2);
  for (const item of await all.getByRole('listitem').all())
    await expect(item).not.toContainText('€');
  await expect(all.getByRole('listitem').first()).toContainText('$');
});

test('every merchant of the period is listed, searchable, and opens in the rail', async ({
  page,
}) => {
  await page.setViewportSize({width: 375, height: 812});
  await mockSignedIn(page);
  const requests = await mockMerchants(page);
  await page.goto('/insights?period=2025&merchants=all');

  await expect
    .poll(() =>
      requests.some(
        (params) =>
          params.get('from') === '2025-01-01' &&
          params.get('to') === '2025-12-31' &&
          params.get('limit') === '50',
      ),
    )
    .toBe(true);
  const all = panel(page).getByRole('region', {name: 'All merchants'});
  await expect(all).toContainText('5 merchants, most spent first');
  await expect(all.getByRole('listitem')).toHaveCount(2);
  await all.getByRole('button', {name: 'Load more'}).click();
  await expect(all.getByRole('listitem')).toHaveCount(4);
  await all.getByRole('button', {name: 'Load more'}).click();
  await expect(all.getByRole('listitem')).toHaveCount(5);
  await expect(all.getByRole('listitem').nth(4)).toContainText(
    'Example Employer3 transactions+€98,765.43',
  );
  await expect(all.getByRole('listitem').nth(2)).toContainText('1,284 transactions · last 12 Oct');
  await expectNoHorizontalOverflow(page);

  await panel(page).getByRole('searchbox', {name: 'Search merchants and people'}).fill('burger');
  const results = panel(page).getByRole('region', {name: 'Search results'});
  await expect(results).toContainText('1 match');
  await expect(results.getByRole('listitem')).toHaveCount(1);
  await results.getByRole('button').click();
  await expect(panel(page).getByRole('heading', {name: 'Example Burger'})).toBeVisible();
  await panel(page).getByRole('button', {name: 'All merchants'}).click();
  await expect(
    panel(page).getByRole('searchbox', {name: 'Search merchants and people'}),
  ).toHaveValue('burger');
  await expect(results.getByRole('listitem')).toHaveCount(1);
  await panel(page).getByRole('searchbox', {name: 'Search merchants and people'}).fill('nobody');
  await expect(results).toContainText('No merchant or person matches that name.');

  const search = panel(page).getByRole('searchbox', {name: 'Search merchants and people'});
  const clear = panel(page).getByRole('button', {name: 'Clear search'});
  const clearBox = await boxOf(clear);
  expect(clearBox.width).toBeGreaterThanOrEqual(44);
  expect(clearBox.height).toBeGreaterThanOrEqual(44);
  await clear.click();
  await expect(search).toHaveValue('');
  await expect(search).toBeFocused();
  await expect(clear).toBeHidden();
  await expect(panel(page).getByRole('region', {name: 'All merchants'})).toBeVisible();
  await search.fill('burger');
  await expect(results).toContainText('1 match');
  // Emptied and typed into again inside the typing pause, the box never stands over the old search's results.
  await search.fill('');
  await search.pressSequentially('nobody');
  expect(await results.getByText('Example Burger').count()).toBe(0);
  await expect(results).toContainText('No merchant or person matches that name.');
  await search.fill('burger');
  await expect(results).toContainText('1 match');
  await search.press('Escape');
  await expect(search).toHaveValue('');
  await expect(panel(page).getByRole('region', {name: 'All merchants'})).toBeVisible();
  await search.press('Escape');
  await expect(panel(page)).toBeHidden();
  await expect(page).toHaveURL('/insights?period=2025');
});

test('a later page of merchants that fails keeps the loaded ones and tries that page again', async ({
  page,
}) => {
  await mockSignedIn(page);
  await mockMerchants(page);
  const merchantsLater = await failLaterPages(page, `${API_URL}/merchants?**`, (params) => {
    const offset = params.get('offset');
    return offset && offset !== '0' ? offset : null;
  });
  await page.goto('/insights?merchants=all');

  const all = panel(page).getByRole('region', {name: 'All merchants'});
  await expectFailedPageRetried(all, all.getByRole('listitem'), merchantsLater, {
    loaded: 2,
    after: 4,
  });
});

test('a later page of a merchant’s transactions that fails keeps the listed ones and tries that page again', async ({
  page,
}) => {
  await mockSignedIn(page);
  await mockMerchants(page);
  const transactions = Array.from({length: 25}, (_, index) => {
    const date = `2026-10-${String(25 - index).padStart(2, '0')}`;
    return burgerTransaction(index, {
      id: `00000000-0000-4000-8000-${String(1000 + index).padStart(12, '0')}`,
      transactionDate: date,
      bookingDate: date,
      valueDate: date,
    });
  });
  await page.route(`${API_URL}/bank-transactions?**`, (route) => {
    const params = new URL(route.request().url()).searchParams;
    const size = Number(params.get('pagination[pageSize]'));
    const start = Number(params.get('pagination[pageIndex]')) * size;
    return fulfillJson(route, {transactions: transactions.slice(start, start + size), total: 25});
  });
  const transactionsLater = await failLaterPages(
    page,
    `${API_URL}/bank-transactions?**`,
    (params) => {
      const index = params.get('pagination[pageIndex]');
      return params.has('filter[merchantGroup]') && index && index !== '0' ? index : null;
    },
  );
  await page.goto(`/insights?merchant=${BRAND}`);
  const list = panel(page).getByRole('region', {name: 'Transactions'});
  await expect(list.getByRole('heading', {name: '25 transactions'})).toBeVisible();
  await expectFailedPageRetried(list, list.getByRole('listitem'), transactionsLater, {
    loaded: 10,
    after: 20,
  });
  expect(
    await list
      .getByRole('listitem')
      .getByRole('link')
      .evaluateAll((links) =>
        links.map((link) =>
          new URL((link as HTMLAnchorElement).href).searchParams.get('transactionId'),
        ),
      ),
  ).toEqual(transactions.slice(0, 20).map(({id}) => id));
});

test('merchant details lead with the total, then facts, folded statement names, periods and transactions', async ({
  page,
}) => {
  await page.setViewportSize({width: 375, height: 812});
  await mockSignedIn(page);
  const requests = await mockMerchants(page);
  await page.goto(`/insights?merchant=${BRAND}`);

  const details = panel(page);
  const name = details.getByRole('heading', {name: 'Example Burger'});
  await expect(name).toBeVisible();
  const total = details.getByTestId('merchant-total');
  await expect(total).toHaveText('€310.40');
  const caption = details.getByText('Spent across 40 payments since Oct 2025');
  await expect(caption).toBeVisible();
  await expect(details.getByTestId('merchant-fact')).toHaveText([
    'Average€8.01',
    'How oftenAbout weekly',
    'First payment20 Oct 2025',
    'Latest payment12 Oct 2026',
    'Refunded€10.00',
    'Not in totals2 transactions without a converted amount',
  ]);
  await animationsSettled(details);
  const tops = await Promise.all(
    [
      total,
      name,
      caption,
      details.getByTestId('merchant-fact').first(),
      details.getByRole('region', {name: 'Names on your statements'}),
      details.getByRole('region', {name: 'Spending over time'}),
      details.getByRole('region', {name: 'Transactions'}),
    ].map(async (part) => (await boxOf(part)).y),
  );
  expect(tops).toEqual([...tops].sort((a, b) => a - b));

  const overTime = details.getByRole('region', {name: 'Spending over time'});
  await expect(chartBars(overTime)).toHaveCount(2);
  const billFill = await themeColour(page, 'chart-primary');
  await expect.poll(() => barFills(overTime)).toEqual([billFill]);
  const note = overTime.getByTestId('chart-readout');
  const toggle = overTime.getByRole('radiogroup', {name: 'Group spending by'});
  const chartTop = (await boxOf(panelChart(overTime).locator('svg.recharts-surface'))).y;
  await inspectBar(page, chartBars(overTime).first());
  await expect(total).toHaveText('€40.00');
  await expect(note).toHaveText('Aug 2026');
  await expect(toggle).toBeHidden();
  expect((await boxOf(panelChart(overTime).locator('svg.recharts-surface'))).y).toBe(chartTop);
  await expect(caption).toBeVisible();
  await inspectBar(page, chartBars(overTime).last());
  await expect(total).toHaveText('€30.40');
  await expect(note).toHaveText('Oct 2026 so far');
  await name.hover();
  await expect(total).toHaveText('€310.40');
  await expect(note).toHaveText('');
  await expect(toggle).toBeVisible();
  await expect(
    overTime.getByRole('table', {name: 'Spending per month'}).getByRole('row'),
  ).toHaveCount(4);
  await overTime.getByRole('radio', {name: 'Year'}).click();
  await expect(overTime.getByRole('table', {name: 'Spending per year'})).toContainText('2026€250');
  expect(
    requests.some(
      (params) => params.get('interval') === 'year' && params.get('to') === '2026-10-18',
    ),
  ).toBe(true);

  const grouped = details.getByRole('region', {name: 'Names on your statements'});
  const fold = grouped.getByRole('button', {name: '2 names on your statements'});
  await expect(grouped.getByTestId('merchant-statement-name')).toHaveCount(0);
  await fold.click();
  await expect(fold).toHaveAttribute('aria-expanded', 'true');
  await expect(grouped.getByTestId('merchant-statement-name')).toHaveCount(2);
  await expect(grouped.getByTestId('merchant-statement-name').first()).toContainText(
    /^.+25 payments · last .+€200\.40$/,
  );

  const transactions = details.getByRole('region', {name: 'Transactions'});
  await expect(transactions.getByRole('heading', {name: '2 transactions'})).toBeVisible();
  const rows = transactions.getByRole('link', {name: /Example Burger NL/});
  await expect(rows.first()).toContainText('14 Oct · Pending');
  await expect(rows.nth(1)).toContainText('12 Oct');
  await expect(rows.nth(1)).not.toContainText('Pending');
  expect(requests.some((params) => params.get('filter[merchantGroup]') === BRAND)).toBe(true);
  await expectNoHorizontalOverflow(page);
  await animationsSettled(details);
  const rowAndTile = async () => {
    const [row, tile] = await Promise.all([
      boxOf(rows.first()),
      boxOf(rows.first().getByTestId('merchant-logo-tile')),
    ]);
    return {row: row.height, tile: [tile.width, tile.height]};
  };
  expect(await rowAndTile()).toEqual({row: 60, tile: [36, 36]});
  const lastRow = rows.last();
  const lastInDrawer = () => lastRow.evaluate(isInScroller);
  expect(await lastInDrawer()).toBe(false);
  await details.getByRole('heading', {name: 'Example Burger'}).hover();
  await expect(async () => {
    if (!(await lastInDrawer())) await page.mouse.wheel(0, 120);
    expect(await lastInDrawer()).toBe(true);
  }).toPass();
  await page.setViewportSize({width: 1440, height: 900});
  await expect(page.getByRole('complementary', {name: 'Merchant'})).toBeVisible();
  expect(await rowAndTile()).toEqual({row: 60, tile: [36, 36]});

  await transactions.getByRole('link', {name: 'Open in Transactions'}).click();
  await expect(page).toHaveURL(new RegExp(`/transactions\\?merchantGroup=${BRAND}`));
  await expect(page.getByRole('button', {name: 'Remove filter: Example Burger'})).toBeVisible();
});

for (const scenario of [
  {name: 'desktop', width: 1440, scale: 1},
  {name: 'tablet', width: 768, scale: 1},
  {name: 'phone', width: 390, scale: 1},
  {name: 'phone in dark', width: 390, scale: 1, theme: 'dark' as const},
  {name: 'narrow phone', width: 320, scale: 1},
  {name: 'large amounts', width: 320, scale: 1, amount: '-12345678.90', currency: 'CHF'},
  {name: 'large text', width: 320, scale: 2},
]) {
  test(`transaction details open their merchant in place on ${scenario.name}`, async ({page}) => {
    test.slow();
    await mockSignedIn(page);
    await mockMerchants(page);
    await mockJson(page, `${API_URL}/merchants/${BRAND}`, worstBurger);
    const listed = [
      burgerTransaction(4, {transactionStatus: 'PDNG'}),
      burgerTransaction(2, {amount: '10.00', category: 'REFUND'}),
      ...Array.from({length: 23}, (_, index) => {
        const day = `2026-09-${String(28 - index).padStart(2, '0')}`;
        return burgerTransaction(10 + index, {
          transactionDate: day,
          bookingDate: day,
          valueDate: day,
          displayDescription: `Example Burger NL ${UNBROKEN_NAME}`,
          amount: scenario.amount ?? '-123456.78',
          currency: scenario.currency ?? 'EUR',
        });
      }),
    ];
    let answerSecond = () => {};
    const secondAnswered = new Promise<void>((resolve) => (answerSecond = resolve));
    await page.route(`${API_URL}/bank-transactions?**`, async (route) => {
      const params = new URL(route.request().url()).searchParams;
      if (!params.has('filter[merchantGroup]')) return route.fallback();
      if ([...params.keys()].some((key) => key.includes('date')))
        return fulfillJson(route, datedPage(listed, params));
      const index = Number(params.get('pagination[pageIndex]'));
      if (index === 1) await secondAnswered;
      const size = Number(params.get('pagination[pageSize]'));
      // A transaction synced after the first read moves every later page down by one.
      const start = Math.max(0, index * size - 1);
      return fulfillJson(route, {transactions: listed.slice(start, start + size), total: 25});
    });
    const transaction = burgerTransaction(4, {
      amount: scenario.amount ?? '-8.00',
      currency: scenario.currency ?? 'EUR',
    });
    await mockJson(page, `${API_URL}/bank-transactions/${transaction.id}`, transaction);
    await page.setViewportSize({width: scenario.width, height: 844});
    if (scenario.theme) await storeTheme(page, scenario.theme);
    const sort = encodeURIComponent('{"by":"amount","order":"DESC"}');
    await page.goto(`/transactions?search=Burger&sort=${sort}`);
    if (scenario.theme) await expectTheme(page, scenario.theme);
    await page.getByTestId(`bank-transaction-row-${transaction.id}`).getByRole('button').click();
    const inspector = page.getByTestId('bank-transaction-inspector');
    const history = inspector.getByTestId('merchant-link');
    await expect(history).toHaveText(`Merchant${UNBROKEN_NAME}41 payments since Oct 2025`);
    const kind = inspector.locator('header').getByText('Transaction', {exact: true});
    const around = inspector.getByRole('list', {name: 'Payments around this one'});
    await expect(around.getByTestId('history-payment')).toHaveText([
      /^14 Oct 2026This payment-€8\.00$/,
      /^12 Oct 2026\+?€10\.00$/,
      /^28 Sep 2026/,
    ]);
    await expect(around.locator('[aria-current="true"]')).toContainText('14 Oct 2026');
    // Each panel's kind line, Back and Close share one centre line, in the same place from panel to panel.
    const centreIn = (locator: Locator) =>
      locator.evaluate((element) => {
        const box = element.getBoundingClientRect();
        const panel = element.closest('[data-testid="bank-transaction-inspector"]')!;
        return box.y + box.height / 2 - panel.getBoundingClientRect().y;
      });
    const cornerLine = async (root: Locator, back: boolean) => {
      const icons = [
        root.locator('header > p > svg').first(),
        root.getByRole('button', {name: /^Close/}).locator('svg'),
        ...(back ? [root.getByRole('button', {name: /^Back to/}).locator('svg')] : []),
      ];
      const centres = await Promise.all(icons.map(centreIn));
      for (const centre of centres) expect(Math.abs(centre - centres[0])).toBeLessThanOrEqual(0.5);
      return centres[0];
    };
    const transactionLine = await cornerLine(inspector, false);
    await expect(inspector.getByTestId('history-all-payments')).toHaveText('All 25 payments');
    // Two payments have no converted amount, so no total is shown; payments in two months only draw no bars.
    await expect(inspector.getByRole('status', {name: 'Loading months'})).toHaveCount(0);
    await expect(inspector.getByTestId('merchant-months')).toHaveCount(0);
    const listView = new URL(page.url()).search;
    expect(listView).toContain('search=Burger');
    expect(listView).toContain('amount');
    // Enlarge text without also doubling rem-based padding and icon dimensions.
    const enlarge = (root: Locator) =>
      root.evaluate((element: Element, scale: number) => {
        const text = [...element.querySelectorAll<HTMLElement>('h2, p, span, a')].map((el) => ({
          el,
          size: parseFloat(getComputedStyle(el).fontSize),
          line: parseFloat(getComputedStyle(el).lineHeight),
        }));
        for (const {el, size, line} of text) {
          el.style.fontSize = `${size * scale}px`;
          if (Number.isFinite(line)) el.style.lineHeight = `${line * scale}px`;
        }
      }, scenario.scale);
    if (scenario.scale > 1) await enlarge(inspector);
    await animationsSettled(inspector);
    const amount = inspector.getByTestId('bank-transaction-detail-amount');
    const properties = inspector.getByTestId('transaction-properties');
    const date = properties.getByRole('definition').filter({hasText: /^14 Oct 2026$/});
    const type = properties.getByRole('definition').filter({hasText: /^Card Payment$/});
    const [amountBox, dateBox, typeBox, historyBox, inspectorBox] = await Promise.all(
      [amount, date, type, history, inspector].map(boxOf),
    );
    expect(dateBox.y).toBeGreaterThanOrEqual(amountBox.y + amountBox.height);
    expect(typeBox.y).toBeGreaterThanOrEqual(dateBox.y + dateBox.height);
    expect(historyBox.y).toBeGreaterThanOrEqual(
      Math.max(dateBox.y + dateBox.height, typeBox.y + typeBox.height),
    );
    if (scenario.width < 768) expect(historyBox.height).toBeGreaterThanOrEqual(44);
    // Reached the way a person does: the wheel over the details, a notch at a time.
    const body = inspector
      .getByTestId('bank-transaction-inspector-body')
      .locator('[data-radix-scroll-area-viewport]');
    for (const locator of [kind, amount, date, type, history]) {
      await body.hover();
      await expect(async () => {
        if (!(await locator.evaluate(isInView))) await page.mouse.wheel(0, 120);
        expect(await locator.evaluate(isInView)).toBe(true);
      }).toPass();
      const box = await boxOf(locator);
      expect(box.x).toBeGreaterThanOrEqual(inspectorBox.x);
      expect(box.x + box.width).toBeLessThanOrEqual(inspectorBox.x + inspectorBox.width);
      expect(await locator.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
    const font = await amount.evaluate((el) => ({
      size: parseFloat(getComputedStyle(el).fontSize),
      line: parseFloat(getComputedStyle(el).lineHeight),
      root: parseFloat(getComputedStyle(document.documentElement).fontSize),
    }));
    if (scenario.amount) {
      await expect(amount).toContainText('12,345,678.90');
      expect(amountBox.height).toBeLessThan(font.line * 1.5);
    } else expect(font.size).toBeGreaterThanOrEqual(font.root * 1.875);
    await expectNoHorizontalOverflow(page);
    // The transaction's details draw this merchant's months from the same request, and expect too few for bars.
    await page.route(`${API_URL}/merchants/${BRAND}/periods?**`, (route) =>
      new URL(route.request().url()).searchParams.get('interval') === 'week'
        ? fulfillJson(route, worstWeeks)
        : route.fallback(),
    );
    if (scenario.scale > 1) {
      await history.focus();
      await page.keyboard.press('Enter');
    } else {
      await history.click();
    }
    const merchant = inspector.getByRole('region', {name: 'Merchant', exact: true});
    await expect(merchant.getByRole('heading', {name: UNBROKEN_NAME})).toBeVisible();
    await expect(merchant.locator('header').getByText('Merchant', {exact: true})).toBeVisible();
    await expect(merchant).toBeFocused();
    expect(Math.abs((await cornerLine(merchant, true)) - transactionLine)).toBeLessThanOrEqual(0.5);
    expect(new URL(page.url()).search).toBe(listView);
    await expect(amount).toBeHidden();
    // The pointer rests where the button was, which may now be over the chart.
    await merchant.getByRole('heading', {name: UNBROKEN_NAME}).hover();
    await expect(merchant.getByTestId('merchant-total')).toHaveText('€1,234,567.89');
    const overTime = merchant.getByRole('region', {name: 'Spending over time'});
    await overTime.getByRole('radio', {name: 'Week'}).click();
    await expect(chartBars(overTime)).toHaveCount(19);
    const fills = new Set([
      await themeColour(page, 'chart-primary'),
      await themeColour(page, 'chart-in'),
    ]);
    await expect.poll(async () => new Set(await barFills(overTime))).toEqual(fills);
    const lastBar = chartBars(overTime).last();
    await merchant.hover();
    await expect(async () => {
      if (!(await lastBar.evaluate(isInView))) await page.mouse.wheel(0, 120);
      expect(await lastBar.evaluate(isInView)).toBe(true);
    }).toPass();
    await animationsSettled(inspector);
    await expectAxisLabelsInside(overTime);
    const headline = merchant.getByTestId('merchant-total');
    const note = overTime.getByTestId('chart-readout');
    const [before, chartBefore] = await Promise.all([
      boxOf(headline),
      boxOf(panelChart(overTime).locator('svg.recharts-surface')),
    ]);
    await inspectBar(page, lastBar);
    await expect(headline).toHaveText('€245,678.99');
    await expect(note).toHaveText('Week of 12 Oct 2026 so far · +€85,185.93 received');
    expect((await boxOf(headline)).height).toBe(before.height);
    expect((await boxOf(panelChart(overTime).locator('svg.recharts-surface'))).y).toBe(
      chartBefore.y,
    );
    await expectNoHorizontalOverflow(page);
    await inspectBar(page, chartBars(overTime).nth(2));
    await expect(headline).toHaveText('+€93,827.43');
    await expect(headline).toHaveCSS('color', await themeColour(page, 'success'));
    await expect(note).toHaveText('Week of 24 Aug 2026');
    expect((await boxOf(panelChart(overTime).locator('svg.recharts-surface'))).y).toBe(
      chartBefore.y,
    );
    await overTime.getByText('Over time', {exact: true}).hover();
    await expect(headline).toHaveText('€1,234,567.89');
    await expect(note).toHaveText('');
    await expect(merchant.getByTestId('merchant-fact')).toHaveText([
      'Average€123,456.78',
      'How oftenAbout weekly',
      'First payment20 Oct 2025',
      'Latest payment12 Oct 2026',
      'Refunded€54,321.09',
      'Received+€98,765.43',
      'Not in totals2 transactions without a converted amount',
    ]);
    await expectNoHorizontalOverflow(page);
    const listItems = merchant.getByRole('region', {name: 'Transactions'}).getByRole('listitem');
    await expect(listItems).toHaveCount(10);
    const loadMore = merchant.getByRole('button', {name: 'Load more'});
    try {
      await loadMore.click();
      await expect(loadMore).toHaveAttribute('aria-busy', 'true');
      await expect(listItems).toHaveCount(10);
    } finally {
      answerSecond();
    }
    await expect(listItems).toHaveCount(20);
    expect(
      await listItems
        .getByRole('link')
        .evaluateAll((links) =>
          links.map((link) =>
            new URL((link as HTMLAnchorElement).href).searchParams.get('transactionId'),
          ),
        ),
    ).toEqual(listed.slice(0, 20).map(({id}) => id));
    const names = merchant.getByRole('region', {name: 'Names on your statements'});
    await names.getByRole('button', {name: '3 names on your statements'}).click();
    if (scenario.scale > 1) await enlarge(merchant);
    await expectNoHorizontalOverflow(page);
    await animationsSettled(inspector);
    // Nothing reaches past the panel: the name wraps to two lines at most and a statement name is cut short.
    const spill = await merchant.evaluate((root) => {
      const {left, right} = root.getBoundingClientRect();
      // The chart's drawing and the table that says it in words lay themselves out.
      return [...root.querySelectorAll('*')]
        .filter((node) => !node.closest('svg, .sr-only'))
        .filter((node) => {
          const box = node.getBoundingClientRect();
          return box.width > 0 && (box.left < left - 1 || box.right > right + 1);
        })
        .map((node) => `${node.tagName} ${node.className} ${node.textContent?.slice(0, 40)}`);
    });
    expect(spill).toEqual([]);
    await expect(names.getByTestId('merchant-statement-name')).toHaveCount(3);
    for (const item of await names.getByTestId('merchant-statement-name').all())
      expect(await item.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
        true,
      );
    if (scenario.scale === 1) {
      const heading = merchant.getByRole('heading', {name: UNBROKEN_NAME});
      const lineHeight = await heading.evaluate((element) =>
        parseFloat(getComputedStyle(element).lineHeight),
      );
      expect((await boxOf(heading)).height).toBeLessThanOrEqual(lineHeight * 2 + 1);
    }
    const rows = merchant
      .getByRole('region', {name: 'Transactions'})
      .getByRole('link', {name: /Example Burger NL/});
    await expect(rows.first()).toHaveAttribute('aria-current', 'page');
    await expect(rows.first()).toContainText('14 Oct · Pending · This payment');
    await expect(rows.nth(1)).not.toHaveAttribute('aria-current');
    if (scenario.scale === 1) {
      const [rowBox, tileBox] = await Promise.all([
        boxOf(rows.first()),
        boxOf(rows.first().getByTestId('merchant-logo-tile')),
      ]);
      expect({row: rowBox.height, tile: [tileBox.width, tileBox.height]}).toEqual({
        row: 60,
        tile: [36, 36],
      });
    }
    const last = rows.last();
    await merchant.hover();
    expect(await last.evaluate(isInView)).toBe(false);
    await expect(async () => {
      if (!(await last.evaluate(isInView))) await page.mouse.wheel(0, 120);
      expect(await last.evaluate(isInView)).toBe(true);
    }).toPass();
    await merchant.getByRole('button', {name: 'Back to transaction', exact: true}).click();
    await expect(merchant).toHaveCount(0);
    await expect(history).toBeFocused();
    await expect(history).toBeInViewport();

    await history.click();
    await expect(listItems).toHaveCount(10);
    await page.evaluate(() => ((window as {samePage?: boolean}).samePage = true));
    await rows.first().click();
    await expect(merchant).toHaveCount(0);
    await expect(amount).toBeVisible();
    await expect(history).toBeFocused();
    expect(new URL(page.url()).search).toBe(listView);
    expect(await page.evaluate(() => (window as {samePage?: boolean}).samePage)).toBe(true);

    const refund = burgerTransaction(2, {amount: '10.00', category: 'REFUND'});
    await mockJson(page, `${API_URL}/bank-transactions/${refund.id}`, refund);
    await history.click();
    const wide = scenario.width >= 768;
    if (wide) await page.setViewportSize({width: scenario.width, height: 300});
    const scroller = pageScroller(page);
    const listTop = await scroller.evaluate((element) => {
      element.scrollTo(0, element.scrollHeight);
      return element.scrollTop;
    });
    if (wide) expect(listTop).toBeGreaterThan(0);
    await rows.nth(1).click();
    await expect(merchant).toHaveCount(0);
    await expect(amount).toContainText('10.00');
    expect(await scroller.evaluate((element) => element.scrollTop)).toBe(listTop);
    if (wide) await page.setViewportSize({width: scenario.width, height: 844});
    await expect(
      inspector.getByTestId('bank-transaction-inspector-body').getByRole('heading', {level: 2}),
    ).toBeFocused();
    expect(new URL(page.url()).search).toBe(listView.replace(transaction.id, refund.id));
    await page.keyboard.press('Escape');
    await expect(inspector).toHaveCount(0);
    expect(new URL(page.url()).search).toBe(
      listView.replace(`&transactionId=${transaction.id}`, ''),
    );
    await page.goBack();
    expect(page.url()).not.toContain('/transactions');
  });
}

test('a merchant that fails to load says so once and goes back to the transaction', async ({
  page,
}) => {
  await mockSignedIn(page);
  await mockMerchants(page);
  await page.route(`${API_URL}/merchants/${BRAND}`, (route) =>
    fulfillJson(route, {message: 'Internal server error'}, 500),
  );
  const transaction = burgerTransaction(4);
  await page.setViewportSize({width: 390, height: 844});
  await page.goto(`/transactions?transactionId=${transaction.id}`);
  const inspector = page.getByTestId('bank-transaction-inspector');
  await inspector.getByTestId('merchant-link').click();
  const merchant = inspector.getByRole('region', {name: 'Merchant', exact: true});
  await expect(merchant.getByText("Couldn't load this merchant", {exact: true})).toHaveCount(1);
  await expect(page.getByText("Couldn't load this merchant", {exact: true})).toHaveCount(1);
  await merchant.getByRole('button', {name: 'Transaction'}).click();
  await expect(merchant).toHaveCount(0);
  await expect(inspector.getByTestId('bank-transaction-detail-amount')).toBeVisible();
});

test.describe('on a touch phone', () => {
  test.use({viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true});

  for (const entry of ['Insights', 'transaction details'] as const) {
    test(`a finger scrolls a merchant opened from ${entry}`, async ({page, browserName}) => {
      test.skip(browserName !== 'chromium', 'Touch gestures are sent with Chromium DevTools.');
      await mockSignedIn(page);
      await mockMerchants(page);
      const sheet =
        entry === 'Insights' ? panel(page) : page.getByTestId('bank-transaction-inspector');
      if (entry === 'Insights') {
        await page.goto(`/insights?merchant=${BRAND}`);
      } else {
        const transaction = burgerTransaction(4);
        await mockJson(page, `${API_URL}/bank-transactions/${transaction.id}`, transaction);
        await page.goto(`/transactions?transactionId=${transaction.id}`);
        await sheet.getByTestId('merchant-link').click();
      }
      const transactions = sheet.getByRole('region', {name: 'Transactions'});
      await expect(transactions.getByRole('heading', {name: '2 transactions'})).toBeAttached();
      await animationsSettled(sheet);
      const box = await boxOf(sheet);
      const last = transactions.getByRole('link', {name: /Example Burger NL/}).last();
      const lastInSheet = () => last.evaluate(isInScroller);

      const cdp = await page.context().newCDPSession(page);
      const x = box.x + box.width / 2;
      const [from, to] = [box.y + box.height - 40, box.y + 120];
      const swipeUp = async () => {
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: [{x, y: from}],
        });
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
    });
  }
});

test('a payment opened from Recurring opens payments from its merchant in place', async ({
  page,
}) => {
  await mockSignedIn(page);
  await mockMerchants(page);
  const key = 'c3'.repeat(16);
  await mockJson(
    page,
    `${API_URL}/recurring-series?**`,
    recurringLists([recurringSeries({key, name: 'Example Burger NL'})]),
  );
  const transaction = burgerTransaction(4);
  const address = `/recurring?series=${key}&payment=${transaction.id}`;
  await page.goto(address);
  await page.getByTestId('merchant-link').click();
  const merchant = page.getByRole('region', {name: 'Merchant', exact: true});
  await merchant
    .getByRole('region', {name: 'Transactions'})
    .getByRole('link', {name: /This payment/})
    .click();
  await expect(merchant).toHaveCount(0);
  await expect(page.getByRole('button', {name: 'Back to recurring payment'})).toBeVisible();
  const url = new URL(page.url());
  expect(url.pathname + url.search).toBe(address);

  // Another payment opens in the same place, with Back to the series.
  const refund = burgerTransaction(2, {amount: '10.00', category: 'REFUND'});
  await mockJson(page, `${API_URL}/bank-transactions/${refund.id}`, refund);
  await page.getByTestId('merchant-link').click();
  await merchant
    .getByRole('region', {name: 'Transactions'})
    .getByRole('link', {name: /Example Burger NL/})
    .nth(1)
    .click();
  await expect(merchant).toHaveCount(0);
  await expect(page).toHaveURL(
    new RegExp(`^[^?]*/recurring\\?series=${key}&payment=${refund.id}$`),
  );
  await expect(page.getByTestId('bank-transaction-detail-amount')).toContainText('10.00');
  await page.getByRole('button', {name: 'Back to recurring payment'}).click();
  await expect(page).toHaveURL(new RegExp(`^[^?]*/recurring\\?series=${key}$`));
});

test('a merchant without transactions shows not found', async ({page}) => {
  await mockSignedIn(page);
  await mockMerchants(page);
  await page.goto(`/insights?merchant=${PERSON}`);
  await expect(panel(page).getByRole('heading', {name: 'Merchant not found'})).toBeVisible();
  await panel(page).getByRole('button', {name: 'Close', exact: true}).click();
  await expect(page).toHaveURL('/insights');
  await expect(page.getByRole('region', {name: 'Top merchants'})).toBeVisible();
});

test('a merchant can be closed while it loads, and one that fails offers to try again or close, in the side sheet below 1280px', async ({
  page,
}) => {
  await page.setViewportSize({width: 1024, height: 768});
  await mockSignedIn(page);
  await mockMerchants(page);
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(`${API_URL}/merchants/${BRAND}`, async (route) => {
    await held;
    await fulfillJson(route, {message: 'Internal server error'}, 500);
  });
  await page.goto(`/insights?merchant=${BRAND}`);
  try {
    await expect(panel(page).getByRole('img', {name: 'Loading merchant'})).toBeVisible();
    await expect(panel(page).getByRole('button', {name: 'Close merchant'})).toBeVisible();
  } finally {
    release();
  }
  await expect(
    panel(page).getByRole('heading', {name: "Couldn't load this merchant"}),
  ).toBeVisible();
  expect(await countAfterToasts(page, page.getByText("Couldn't load this merchant"))).toBe(1);
  await expect(panel(page).getByRole('button', {name: 'Try again'})).toBeVisible();
  await expect(panel(page)).toHaveRole('dialog');
  await panel(page).getByRole('button', {name: 'Close', exact: true}).click();
  await expect(page).toHaveURL('/insights');
});

test('an invalid merchant id in the link opens Insights without it', async ({page}) => {
  await mockSignedIn(page);
  await mockMerchants(page);
  await page.goto('/insights?merchant=not-a-merchant');
  await expect(page.getByRole('region', {name: 'Top merchants'})).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
});

/** Answers the reporting currency; with `holdNext` set, holds the next read, answering what the server had when it began. */
async function mockHeldSettings(page: Page) {
  const api = {settings: SETTLED_REPORTING_CURRENCY, reads: 0, holdNext: false};
  let readBegan!: () => void;
  const began = new Promise<void>((resolve) => (readBegan = resolve));
  let releaseRead!: () => void;
  const released = new Promise<void>((resolve) => (releaseRead = resolve));
  await page.route(`${API_URL}/reporting-currency`, async (route) => {
    api.reads += 1;
    const answer = api.settings;
    if (api.holdNext) {
      api.holdNext = false;
      readBegan();
      await released;
    }
    return fulfillJson(route, answer);
  });
  return {api, began, release: () => releaseRead()};
}

async function mockMerchantsIn(page: Page, requests: URLSearchParams[]) {
  const state = {currency: 'EUR', answer: Promise.resolve()};
  await page.route(`${API_URL}/merchants?**`, async (route) => {
    const params = new URL(route.request().url()).searchParams;
    requests.push(params);
    await state.answer;
    const offset = Number(params.get('offset'));
    return fulfillJson(route, {
      baseCurrency: state.currency,
      merchants: allMerchants.slice(offset, offset + 2),
      total: allMerchants.length,
    } satisfies MerchantGroupsResponse);
  });
  return state;
}

test('a list answering in a currency changed elsewhere while the settings are being read reloads once they are in', async ({
  page,
}) => {
  await mockSignedIn(page);
  const requests = await mockMerchants(page);
  const settings = await mockHeldSettings(page);
  const merchants = await mockMerchantsIn(page, requests);
  await page.goto('/insights?merchants=all');
  const all = panel(page).getByRole('region', {name: 'All merchants'});
  await expect(all.getByRole('listitem').first()).toContainText('€');
  // Settled, so regaining focus reads the settings and the list again.
  await page.waitForTimeout(1_000);

  // The window regains focus. Once the settings read has begun, another device switches to USD, and the list
  // answers in USD before that read, which began earlier, answers EUR.
  settings.api.holdNext = true;
  let changed!: () => void;
  merchants.answer = new Promise<void>((resolve) => (changed = resolve));
  try {
    await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
    await settings.began;
    settings.api.settings = {...settings.api.settings, currency: 'USD'};
    merchants.currency = 'USD';
    changed();
    await expect(all.getByRole('img', {name: 'Loading merchants'})).toBeVisible();
  } finally {
    changed();
    settings.release();
  }

  await expect(all.getByRole('listitem').first()).toContainText('$', {timeout: 5_000});
  for (const item of await all.getByRole('listitem').all())
    await expect(item).not.toContainText('€');
  const reads = settings.api.reads;
  await page.waitForTimeout(1_500);
  expect(settings.api.reads).toBe(reads);
});

test.describe('with seeded transactions', () => {
  test.use({storageState: BULK_CATEGORY_USER_AUTH_FILE});

  // Synthetic rows seeded by the API's bulk-category seed (scripts/seed-data/seed-bulk-category-data.ts).
  const OUTFITTER_REFUND_ID = '00000000-0000-4000-8000-000000000309';

  test('a refund’s details open its merchant, whose total is what was paid less the refund', async ({
    page,
  }) => {
    await page.goto(`/transactions?transactionId=${OUTFITTER_REFUND_ID}`);
    const inspector = page.getByTestId('bank-transaction-inspector');
    await expect(inspector.getByTestId('bank-transaction-detail-amount')).toHaveText('+€20.00');
    await expect(inspector.getByRole('heading', {name: 'Example Outfitter'})).toBeVisible();
    await expect(inspector.getByTestId('merchant-link')).toContainText('Example Outfitter');
    await inspector.getByTestId('merchant-link').click();

    const merchant = page.getByRole('region', {name: 'Merchant', exact: true});
    await expect(merchant.getByRole('heading', {name: 'Example Outfitter'})).toBeVisible();
    await expect(merchant.getByTestId('merchant-total')).toHaveText('€40.00');
    await expect(merchant.getByTestId('merchant-fact')).toHaveText([
      'Average€60.00',
      'Paid on10 Mar 2025',
      'Refunded€20.00',
    ]);
    const transactions = merchant.getByRole('region', {name: 'Transactions'});
    await expect(transactions.getByRole('heading', {name: '2 transactions'})).toBeVisible();
    await expect(transactions.getByRole('link', {name: /Example Outfitter/})).toHaveText([
      'Example Outfitter14 Mar 2025 · This payment+€20.00',
      'Example Outfitter10 Mar 2025-€60.00',
    ]);
    expect(await merchant.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
      true,
    );
  });
});
