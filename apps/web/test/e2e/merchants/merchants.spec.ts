import type {Page} from '@playwright/test';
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
import {mockHistoryEndpoints} from '../../data/home-history.data';
import {recurringLists, recurringSeries} from '../../data/recurring.data';
import {API_URL, expect, test} from '../../fixtures';
import {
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
  isInScroller,
} from '../../utils/layout';
import {
  barFills,
  chartBars,
  inspectBar,
  panelChart,
  themeColour,
} from '../../utils/panel-chart';
import {countAfterToasts} from '../../utils/toasts';
import {transactionDetails} from '../../utils/transaction-details';
import {filterChip} from '../../utils/transaction-filters';

test.use({storageState: {cookies: [], origins: []}, timezoneId: 'Europe/Amsterdam'});

const BRAND = `b_${'1'.repeat(32)}`;
const PERSON = `k_${'2'.repeat(32)}`;
const LONG = `k_${'3'.repeat(32)}`;
const UNBROKEN = `k_${'4'.repeat(32)}`;
const EMPLOYER = `k_${'5'.repeat(32)}`;
const LONG_NAME = 'Example Długoszewska-Przykładowa Catering & Events International Holdings';
const UNBROKEN_NAME = 'ExampleSuperLongMerchantNameWithoutAnySpacesAtAllBV';

const MOVED = {logoColor: null, mainCategory: null, isNew: false, previous: null, lastYear: null};

const ranking: MerchantRanking = {
  baseCurrency: 'EUR',
  interval: 'month',
  start: '2026-10-01',
  end: '2026-10-31',
  through: '2026-10-18',
  comparedPeriods: {
    usual: ['2026-04-01', '2026-05-01', '2026-06-01', '2026-07-01', '2026-08-01', '2026-09-01'],
    previous: ['2026-09-01'],
    lastYear: null,
  },
  spending: '123690.79',
  total: 7,
  merchants: [
    {
      id: LONG,
      name: LONG_NAME,
      kind: 'MERCHANT',
      logoUrl: null,
      spending: '123456.78',
      count: 1,
      usual: '0.00',
      ...MOVED,
    },
    {
      id: BRAND,
      name: 'Example Burger',
      kind: 'BRAND',
      logoUrl: null,
      spending: '64.00',
      count: 5,
      usual: '40.00',
      ...MOVED,
    },
    {
      id: UNBROKEN,
      name: UNBROKEN_NAME,
      kind: 'MERCHANT',
      logoUrl: null,
      spending: '50.00',
      count: 1284,
      usual: '49.00',
      ...MOVED,
    },
    {
      id: PERSON,
      name: 'Alex Example',
      kind: 'MERCHANT',
      logoUrl: null,
      spending: '25.00',
      count: 2,
      usual: '12.00',
      ...MOVED,
    },
    {
      id: `k_${'6'.repeat(32)}`,
      name: 'Jo',
      kind: 'MERCHANT',
      logoUrl: null,
      spending: '0.01',
      count: 1,
      usual: null,
      ...MOVED,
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
  await mockHistoryEndpoints(page);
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
  await page.goto(`/trends?merchant=${BRAND}`);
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
  await page.goto(`/trends?merchant=${BRAND}`);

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
  await expect(filterChip(page, 'Example Burger')).toBeVisible();
});

test.describe('on a touch phone', () => {
  test.use({viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true});

  for (const entry of ['Trends'] as const) {
    test(`a finger scrolls a merchant opened from ${entry}`, async ({page, browserName}) => {
      test.skip(browserName !== 'chromium', 'Touch gestures are sent with Chromium DevTools.');
      await mockSignedIn(page);
      await mockMerchants(page);
      const sheet = panel(page);
      await page.goto(`/trends?merchant=${BRAND}`);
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
  const address = `/upcoming?series=${key}&payment=${transaction.id}`;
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

  const refund = burgerTransaction(2, {amount: '10.00', category: 'REFUND'});
  await mockJson(page, `${API_URL}/bank-transactions/${refund.id}`, refund);
  await page.getByTestId('merchant-link').click();
  await merchant
    .getByRole('region', {name: 'Transactions'})
    .getByRole('link', {name: /Example Burger NL/})
    .nth(1)
    .click();
  await expect(merchant).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`^[^?]*/upcoming\\?series=${key}&payment=${refund.id}$`));
  await expect(page.getByTestId('bank-transaction-detail-amount')).toContainText('10.00');
  await page.getByRole('button', {name: 'Back to recurring payment'}).click();
  await expect(page).toHaveURL(new RegExp(`^[^?]*/upcoming\\?series=${key}$`));
});

test('a merchant without transactions shows not found', async ({page}) => {
  await mockSignedIn(page);
  await mockMerchants(page);
  await page.goto(`/trends?merchant=${PERSON}`);
  await expect(panel(page).getByRole('heading', {name: 'Merchant not found'})).toBeVisible();
  await panel(page).getByRole('button', {name: 'Close', exact: true}).click();
  await expect(page).toHaveURL('/trends');
  await expect(page.getByRole('region', {name: 'By category'})).toBeVisible();
});

test('a merchant can be closed while it loads, and one that fails offers to try again or close, in the side sheet below 1024px', async ({
  page,
}) => {
  await page.setViewportSize({width: 900, height: 768});
  await mockSignedIn(page);
  await mockMerchants(page);
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(`${API_URL}/merchants/${BRAND}`, async (route) => {
    await held;
    await fulfillJson(route, {message: 'Internal server error'}, 500);
  });
  await page.goto(`/trends?merchant=${BRAND}`);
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
  await expect(page).toHaveURL('/trends');
});

test('an invalid merchant id in the link opens Insights without it', async ({page}) => {
  await mockSignedIn(page);
  await mockMerchants(page);
  await page.goto('/trends?merchant=not-a-merchant');
  await expect(page.getByRole('region', {name: 'By category'})).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
});

test.describe('with seeded transactions', () => {
  test.use({storageState: BULK_CATEGORY_USER_AUTH_FILE});

  const OUTFITTER_REFUND_ID = '00000000-0000-4000-8000-000000000309';

  test('a refund’s details lead to its merchant’s history, the payment and the refund', async ({
    page,
  }) => {
    await page.goto(`/transactions?transactionId=${OUTFITTER_REFUND_ID}`);
    const details = transactionDetails(page);
    await expect(details.getByTestId('transaction-amount')).toHaveText('+€20.00');
    await expect(details.getByRole('heading', {name: 'Example Outfitter'})).toBeVisible();
    const history = details.getByRole('button', {name: /^Merchant history/});
    await expect(history).toContainText('2 transactions');
    await history.click();
    const listed = details.getByRole('list', {name: 'Merchant transactions'}).getByRole('listitem');
    await expect(listed).toHaveCount(2);
    await expect(listed.nth(0)).toContainText('+€20.00');
    await expect(listed.nth(1)).toContainText('-€60.00');
  });
});
