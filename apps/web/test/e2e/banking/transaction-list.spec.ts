import type {Locator, Page} from '@playwright/test';
import type {
  BankConnection,
  BankTransaction,
  BankTransactionBulkCategoryPreview,
  BankTransactionBulkCategoryPreviewRequest,
  BankTransactionBulkCategoryResult,
  BankTransactionBulkCategoryUpdate,
  BankTransactionCategoryImpact,
  BankTransactionDayTotals,
  BankTransactionRecurring,
  BankTransactionTotals,
  MerchantGroup,
  MerchantGroupPeriods,
} from '@wisp/contracts';
import {BANK_TRANSACTION_CATEGORIES, BANK_TRANSACTION_MAX_TAGS, TAG_COLORS} from '@wisp/contracts';

import {createAccount} from '../../data/account.data';
import {MOCK_CONNECTION} from '../../data/bank-connection.data';
import {createBankTransaction} from '../../data/bank-transaction.data';
import {expect, test} from '../../fixtures';
import {
  EMPTY_REVIEW_COUNTS,
  failLaterPages,
  fulfillJson,
  mockBankConnections,
  mockBankRefresh,
  mockJson,
} from '../../utils/api-mocks';
import {
  animationsSettled,
  atLargeText,
  boxOf,
  expectNoHorizontalOverflow,
  expectOnCard,
  expectTheme,
  fieldTextStart,
  isRound,
  pageScroller,
  storeTheme,
  wheelIntoView,
  wheelPage,
} from '../../utils/layout';
import {
  barFills,
  chartBars,
  expectAxisLabelsInside,
  panelChart,
  themeColour,
} from '../../utils/panel-chart';
import {rowTint} from '../../utils/row-state';
import {countAfterToasts} from '../../utils/toasts';
import {
  closeTransactionFilters,
  filterChip,
  filtersLayer,
  openFilters,
  openTransactionFilter,
  showUncategorized,
  transactionsUncategorized,
  uncategorizedChip,
} from '../../utils/transaction-filters';

test.use({storageState: {cookies: [], origins: []}, timezoneId: 'Europe/Amsterdam'});

const NOW = new Date('2026-11-10T12:00:00+01:00');
const [CURRENT_ACCOUNT, SAVINGS_ACCOUNT] = MOCK_CONNECTION.bankAccounts;
const CLOSED_ACCOUNT = {
  ...SAVINGS_ACCOUNT,
  id: '00000000-0000-4000-8000-000000000099',
  name: 'Mock closed account',
  isActive: false,
};

type Row = BankTransaction;

const row = (index: number, bookingDate: string, overrides: Partial<Row> = {}): Row => ({
  ...createBankTransaction({
    id: `00000000-0000-4000-8000-${String(5000 + index).padStart(12, '0')}`,
    bookingDate,
    transactionDate: bookingDate,
    displayDescription: `Example Shop ${index + 1}`,
    amount: '-10.00',
    amountInBaseCurrency: '-10.00',
    category: 'GROCERIES',
    categoryStatus: 'COMPLETED',
    categorySource: 'AI',
    bankName: MOCK_CONNECTION.aspspName,
    bankAccountId: CURRENT_ACCOUNT.id,
    bankAccountName: CURRENT_ACCOUNT.name,
  }),
  ...overrides,
});

const uncategorized = (candidate: Row) =>
  candidate.category === 'NEEDS_REVIEW' ||
  (['FAILED', 'SKIPPED'].includes(candidate.categoryStatus) && candidate.category === null);

const historyDate = (index: number) => {
  if (index < 2) return '2026-11-10';
  if (index < 4) return '2026-11-09';
  if (index < 6) return '2026-11-08';
  if (index < 48) return '2026-10-01';
  if (index < 50) return '2025-12-31';
  return '2025-06-01';
};

const historyOverrides = (index: number): Partial<Row> => {
  if (index === 1) return {category: 'NEEDS_REVIEW'};
  if (index === 4) return {category: null, categoryStatus: 'FAILED'};
  if (index === 5)
    return {
      amount: '25.00',
      amountInBaseCurrency: '25.00',
      creditDebitIndicator: 'CRDT',
      direction: 'INCOME',
      cashFlowTreatment: 'INCOME',
      category: 'NEEDS_REVIEW',
    };
  if (index % 3 === 0) return {category: 'SHOPPING'};
  return {};
};

const history = (): Row[] =>
  Array.from({length: 120}, (_, index) => row(index, historyDate(index), historyOverrides(index)));

const connection = (accounts: 'one' | 'several'): BankConnection => ({
  ...MOCK_CONNECTION,
  bankAccounts:
    accounts === 'one' ? [CURRENT_ACCOUNT] : [CURRENT_ACCOUNT, SAVINGS_ACCOUNT, CLOSED_ACCOUNT],
});

async function mockLedger(
  page: Page,
  rows: Row[],
  {
    accounts = 'one',
    bulkOthers = [],
    recheck = false,
  }: {accounts?: 'one' | 'several'; bulkOthers?: Row[]; recheck?: boolean} = {},
) {
  const requests = {
    list: [] as URLSearchParams[],
    totals: [] as URLSearchParams[],
    dayTotals: [] as URLSearchParams[],
    writes: [] as Array<{id: string; category: string; applyToTransactionIds: string[]}>,
    bulkWrites: [] as BankTransactionBulkCategoryUpdate[],
  };
  const setCategory = (ids: string[], category: Row['category']) => {
    for (const [index, candidate] of rows.entries())
      if (ids.includes(candidate.id))
        rows[index] = {
          ...candidate,
          category,
          categoryStatus: 'COMPLETED',
          categorySource: 'MANUAL',
          categoryWaitingUntil: null,
        };
  };
  await page.clock.setFixedTime(NOW);
  await mockJson(page, '**/accounts/me', createAccount({baseCurrency: 'EUR'}));
  await mockBankConnections(page, [connection(accounts)]);
  await mockJson(page, '**/bank-connections/aspsps', []);
  await mockBankRefresh(page);
  await page.route(/\/merchants\/[bk]_[\da-f]{32}$/, (route) =>
    fulfillJson(route, {message: 'Merchant not found'}, 404),
  );
  await page.route('**/bank-transactions/review-counts', (route) => {
    const count = rows.filter(uncategorized).length;
    const waiting = rows
      .flatMap(({category, categoryWaitingUntil}) => (category ? [] : (categoryWaitingUntil ?? [])))
      .sort();
    return fulfillJson(route, {
      ...EMPTY_REVIEW_COUNTS,
      needsReview: count,
      uncategorized: count,
      waiting: waiting.length,
      waitingUntil: waiting[0] ?? null,
      waitingLast: waiting[waiting.length - 1] ?? null,
    });
  });
  const matching = (params: URLSearchParams) => {
    const categories = params.getAll('filter[categories][]');
    const baseAmount = params.get('filter[baseAmount]');
    const from = params.get('filter[date][from]');
    const to = params.get('filter[date][to]');
    return rows.filter(
      (candidate) =>
        (params.get('filter[uncategorized]') !== 'true' || uncategorized(candidate)) &&
        (params.get('filter[waiting]') !== 'true' ||
          (candidate.category === null && candidate.categoryWaitingUntil !== null)) &&
        (categories.length === 0 || categories.includes(String(candidate.category))) &&
        (!baseAmount || (baseAmount === 'MISSING') === (candidate.amountInBaseCurrency === null)) &&
        (!from || candidate.date! >= from) &&
        (!to || candidate.date! <= to),
    );
  };
  const sums = (selected: Row[]) => {
    const sum = (sign: number) =>
      selected
        .filter((candidate) => candidate.amountInBaseCurrency !== null)
        .map((candidate) => Number(candidate.amountInBaseCurrency))
        .filter((amount) => Math.sign(amount) === sign)
        .reduce((total, amount) => total + Math.abs(amount), 0);
    return {
      spending: sum(-1).toFixed(2),
      income: sum(1).toFixed(2),
      net: (sum(1) - sum(-1)).toFixed(2),
    };
  };
  await page.route('**/bank-transactions?**', (route) => {
    if (!['fetch', 'xhr'].includes(route.request().resourceType())) return route.continue();
    const params = new URL(route.request().url()).searchParams;
    requests.list.push(params);
    const selected = [...matching(params)];
    if (params.get('sort[by]') === 'amount') {
      const direction = params.get('sort[order]') === 'ASC' ? 1 : -1;
      selected.sort((a, b) => direction * (Number(a.amount) - Number(b.amount)));
    }
    const size = Number(params.get('pagination[pageSize]'));
    const start = Number(params.get('pagination[pageIndex]')) * size;
    return fulfillJson(route, {
      transactions: selected.slice(start, start + size),
      total: selected.length,
    });
  });
  await page.route('**/bank-transactions/totals?**', (route) => {
    const params = new URL(route.request().url()).searchParams;
    requests.totals.push(params);
    const selected = matching(params);
    return fulfillJson(route, {
      baseCurrency: 'EUR',
      ...sums(selected),
      count: selected.length,
      excluded: {
        missingBaseAmount: selected.filter((candidate) => candidate.amountInBaseCurrency === null)
          .length,
      },
    } satisfies BankTransactionTotals);
  });
  await page.route('**/bank-transactions/day-totals?**', (route) => {
    const params = new URL(route.request().url()).searchParams;
    requests.dayTotals.push(params);
    const selected = matching(params);
    const days = [...new Set(selected.map((candidate) => candidate.date!))].sort().reverse();
    return fulfillJson(route, {
      baseCurrency: 'EUR',
      days: days.map((date) => ({
        date,
        ...sums(selected.filter((candidate) => candidate.date === date)),
      })),
    } satisfies BankTransactionDayTotals);
  });
  await page.route(/\/bank-transactions\/[\da-f-]{36}$/, (route) =>
    fulfillJson(
      route,
      rows.find((candidate) => route.request().url().endsWith(candidate.id)),
    ),
  );
  await page.route(/\/bank-transactions\/[\da-f-]{36}\/category-impact\?/, (route) => {
    const url = new URL(route.request().url());
    const segments = url.pathname.split('/');
    const id = segments[segments.length - 2];
    const category = url.searchParams.get('category') as Row['category'];
    const corrected = rows.find((candidate) => candidate.id === id)!;
    const others = rows.filter(
      (candidate) =>
        candidate.id !== id &&
        candidate.displayDescription === corrected.displayDescription &&
        candidate.category !== category,
    );
    const impactAction = () => {
      if (others.length > 0 && recheck) return 'RECHECK';
      if (others.length > 0) return 'APPLY';
      return null;
    };
    return fulfillJson(route, {
      action: impactAction(),

      category: others.length > 0 && !recheck ? category : null,
      total: others.length,
      transactions: others.map((other) => ({
        id: other.id,
        displayDescription: other.displayDescription,
        transactionDate: other.transactionDate,
        bookingDate: other.bookingDate,
        amount: other.amount,
        currency: other.currency,
        category: other.category,
        categorySource: other.categorySource,
        categoryStatus: other.categoryStatus,
      })),
    } satisfies BankTransactionCategoryImpact);
  });
  await page.route('**/bank-transactions/bulk-category/preview', (route) =>
    fulfillJson(route, {
      transactions: bulkOthers.map((other) => ({
        id: other.id,
        displayDescription: other.displayDescription,
        transactionDate: other.transactionDate,
        bookingDate: other.bookingDate,
        amount: other.amount,
        currency: other.currency,
        category: other.category,
        categorySource: other.categorySource,
        categoryStatus: other.categoryStatus,
        action: other.category === 'TRANSFER_OUT' ? 'RECHECK' : 'APPLY',
        appliedCategory: other.category === 'TRANSFER_OUT' ? null : 'HOUSING_AND_UTILITIES',
      })),
      total: bulkOthers.length,
      selected:
        (route.request().postDataJSON() as BankTransactionBulkCategoryPreviewRequest).transactionIds
          ?.length ?? 0,
    } satisfies BankTransactionBulkCategoryPreview),
  );
  await page.route(/\/bank-transactions\/[\da-f-]{36}\/category$/, (route) => {
    const segments = new URL(route.request().url()).pathname.split('/');
    const id = segments[segments.length - 2];
    const body = route.request().postDataJSON() as Omit<(typeof requests.writes)[number], 'id'>;
    requests.writes.push({id, ...body});
    setCategory([id, ...body.applyToTransactionIds], body.category as Row['category']);
    return fulfillJson(
      route,
      rows.find((candidate) => candidate.id === id),
    );
  });
  await page.route('**/bank-transactions/bulk-category', (route) => {
    const body = route.request().postDataJSON() as BankTransactionBulkCategoryUpdate;
    const ids = body.transactionIds ?? [];
    requests.bulkWrites.push(body);
    setCategory(ids, body.category);
    return fulfillJson(route, {updated: ids.length} satisfies BankTransactionBulkCategoryResult);
  });
  return requests;
}

const listRows = (page: Page) => page.getByTestId(/^bank-transaction-row-/);
const ledger = (page: Page) => page.getByTestId('bank-transaction-ledger');
const summaryLine = (page: Page) => page.getByRole('region', {name: 'In this view'});
const last = <T>(items: T[]) => items[items.length - 1];
const textOf = (locator: Locator) =>
  locator.evaluate((element: HTMLElement) => element.innerText.replace(/\s+/g, ' ').trim());

const searchLine = (input: Locator) =>
  input.evaluate((element) => {
    const field = getComputedStyle(element);
    const row = getComputedStyle(element.parentElement!);
    return {
      height: field.height,
      fill: field.backgroundColor,
      border: field.borderTopWidth,
      outline: field.outlineStyle,
      hairline: row.borderBottomWidth,
      inset: row.paddingLeft,
      spansPanel:
        element.parentElement!.getBoundingClientRect().width ===
        element.parentElement!.parentElement!.clientWidth,
    };
  });
const SEARCH_LINE = {
  height: '44px',
  fill: 'rgba(0, 0, 0, 0)',
  border: '0px',
  outline: 'none',
  hairline: '1px',
  inset: '12px',
  spansPanel: true,
};

const ALL_TOTALS =
  'In this view Spending €1,190.00 Income €25.00 Left over -€1,165.00 120 transactions Newest first';
const SHOPPING_TOTALS =
  'In this view Spending €400.00 Income €0.00 Left over -€400.00 40 transactions Newest first';

test('groups rows by day under each day’s total and loads fifty more at a time', async ({page}) => {
  const unbooked = row(120, '2026-11-10', {
    bookingDate: null,
    displayDescription: 'Example Pending',
  });
  const paidSunday = row(121, '2026-11-10', {
    transactionDate: '2026-11-08',
    date: '2026-11-08',
    displayDescription: 'Example Paid Sunday',
  });
  const ledgerRows = history();
  ledgerRows[2] = {
    ...ledgerRows[2],
    cashFlowTreatment: 'INTERNAL',
    ownTransfer: {evidence: 'IBAN', counterpart: null},
  };
  ledgerRows[3] = {...ledgerRows[3], category: null};
  const rows = [
    ...ledgerRows.slice(0, 2),
    unbooked,
    ...ledgerRows.slice(2, 6),
    paidSunday,
    ...ledgerRows.slice(8),
  ];
  const requests = await mockLedger(page, rows);
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/transactions');

  await expect(listRows(page)).toHaveCount(50);
  const days = ledger(page).getByRole('region');
  await expect(days.getByRole('heading', {level: 2})).toHaveText([
    'Today',
    'Yesterday',
    'Sun 8 Nov',
    'Thu 1 Oct',
    'Wed 31 Dec 2025',
  ]);
  const dayNames = await days.evaluateAll((sections) =>
    sections.map((section) => section.getAttribute('aria-label')),
  );
  expect(dayNames).toEqual([
    'Tuesday 10 November',
    'Monday 9 November',
    'Sunday 8 November',
    'Thursday 1 October',
    'Wednesday 31 December 2025',
  ]);
  const rowOf = (transaction: Row) => page.getByTestId(`bank-transaction-row-${transaction.id}`);
  await expect(rowOf(ledgerRows[0]).getByTestId('ledger-row-category')).toHaveText('Shopping');
  await expect(rowOf(ledgerRows[2]).getByTestId('ledger-row-category')).toHaveText('Own transfer');
  for (const index of [1, 3])
    await expect(rowOf(ledgerRows[index]).getByTestId('ledger-row-category')).toHaveText(
      'Uncategorized',
    );
  await expect(ledger(page).getByTestId('ledger-day-total')).toHaveText([
    'Day total -€30.00',
    'Day total -€20.00',
    'Day total +€5.00',
    'Day total -€400.00',
    'Day total -€20.00',
  ]);
  expect(last(requests.dayTotals)?.get('filter[date][from]')).toBe('2025-12-31');
  expect(last(requests.dayTotals)?.get('filter[date][to]')).toBe('2026-11-10');
  await expect.poll(() => textOf(summaryLine(page))).toBe(ALL_TOTALS);
  await expect(page.getByRole('button', {name: 'Load more'})).toHaveCount(0);

  for (let turn = 0; turn < 20 && (await listRows(page).count()) < 100; turn++)
    await wheelPage(listRows(page).first(), 2000);
  await expect(listRows(page)).toHaveCount(100);
  expect(last(requests.list)?.get('pagination[pageIndex]')).toBe('1');
  expect(last(requests.list)?.get('pagination[pageSize]')).toBe('50');
  await listRows(page).last().getByRole('button').first().focus();
  await page.keyboard.press('End');
  await expect(listRows(page)).toHaveCount(120);
  await expect(page.getByText('All 120 transactions', {exact: true})).toBeVisible();
  expect(new Set(requests.list.map((params) => params.get('pagination[pageIndex]')))).toEqual(
    new Set(['0', '1', '2']),
  );
  await expect.poll(() => last(requests.dayTotals)?.get('filter[date][from]')).toBe('2025-06-01');
  const june = page.getByRole('region', {name: 'Sunday 1 June 2025', exact: true});
  await expect(june).toHaveCount(1);
  await expect(june.getByTestId('ledger-day-total')).toHaveText('Day total -€700.00');
  const today = page.getByRole('region', {name: 'Tuesday 10 November', exact: true});
  await expect(today.getByTestId(/^bank-transaction-row-/)).toHaveCount(3);
  await expect(today.getByTestId(`bank-transaction-row-${unbooked.id}`)).toBeVisible();
  const sunday = page.getByRole('region', {name: 'Sunday 8 November', exact: true});
  await expect(sunday.getByTestId(`bank-transaction-row-${paidSunday.id}`)).toBeVisible();

  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  const later = ledgerRows[110];
  await page.route(`**/bank-transactions/${later.id}`, async (route) => {
    await held;
    await fulfillJson(route, later);
  });
  try {
    await page.getByTestId(`bank-transaction-row-${later.id}`).getByRole('button').first().click();
    const inspector = page.getByTestId('bank-transaction-inspector');
    await expect(inspector.getByRole('heading', {name: 'Example Shop 111'})).toBeVisible();
  } finally {
    release();
  }
  await page.keyboard.press('Escape');

  const sort = await openTransactionFilter(page, 'Sort by');
  await sort.getByRole('button', {name: 'Largest in first'}).click();
  await closeTransactionFilters(page);
  await expect(ledger(page).getByRole('heading')).toHaveCount(0);
  await expect(page.getByRole('list', {name: 'Transactions'})).toBeVisible();
  await expect(listRows(page).first()).toContainText('Example Shop 6');
  await expect(listRows(page).first()).toContainText('8 Nov');
  await expect(listRows(page)).toHaveCount(50);
});

test.describe('on a touch phone', () => {
  test.use({hasTouch: true});

  test('more rows load as a finger scrolls the list', async ({page, browserName}) => {
    test.skip(browserName !== 'chromium', 'A finger is sent through Chromium CDP.');
    const requests = await mockLedger(page, history());
    await page.setViewportSize({width: 390, height: 844});
    await page.goto('/transactions');
    await expect(listRows(page)).toHaveCount(50);
    const client = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', y?: number) =>
      client.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: y === undefined ? [] : [{x: 195, y}],
      });
    for (let swipe = 0; swipe < 12 && (await listRows(page).count()) < 120; swipe++) {
      await touch('touchStart', 640);
      for (let y = 600; y >= 120; y -= 40) await touch('touchMove', y);
      await touch('touchEnd');
    }
    await expect(listRows(page)).toHaveCount(120);
    expect(new Set(requests.list.map((params) => params.get('pagination[pageIndex]')))).toEqual(
      new Set(['0', '1', '2']),
    );
    await expect(page.getByText('All 120 transactions', {exact: true})).toBeVisible();
  });
});

test.describe('west of UTC', () => {
  test.use({timezoneId: 'America/New_York'});

  test('the side totals keep their figures and the count line waits until both the filtered list and its totals arrive', async ({
    page,
  }) => {
    const requests = await mockLedger(page, history());
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto('/transactions');
    const totals = summaryLine(page);
    const strip = page.getByTestId('bank-transactions-summary-strip');
    await expect.poll(() => textOf(totals)).toBe(ALL_TOTALS);

    await totals.evaluate((element: HTMLElement) => {
      const parent = element.parentElement!;
      const read = () =>
        (
          parent.querySelector<HTMLElement>('section[aria-labelledby="view-totals-heading"]')
            ?.innerText ?? ''
        )
          .replace(/\s+/g, ' ')
          .trim();
      const lines: string[] = [read()];
      Object.assign(window, {totalsLines: lines});
      new MutationObserver(() => {
        const line = read();
        if (line !== lines[lines.length - 1]) lines.push(line);
      }).observe(parent, {subtree: true, childList: true, characterData: true});
    });
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/bank-transactions/totals?**', async (route) => {
      await held;
      await route.fallback();
    });
    await openTransactionFilter(page, 'Category');
    await page.getByRole('option', {name: 'Shopping', exact: true}).click();
    await closeTransactionFilters(page);
    try {
      await expect.poll(() => last(requests.list)?.get('filter[categories][]')).toBe('SHOPPING');
      await expect(listRows(page).nth(1)).toContainText('Example Shop 4');
      expect(await textOf(totals)).toBe(ALL_TOTALS);
      await expect(strip).toHaveCount(0);
    } finally {
      release();
    }
    await expect.poll(() => textOf(totals)).toBe(SHOPPING_TOTALS);
    await expect(strip).toHaveText(/^\d+ transactions · /);
    expect(await page.evaluate(() => Reflect.get(window, 'totalsLines') as string[])).toEqual([
      ALL_TOTALS,
      SHOPPING_TOTALS,
    ]);
    expect(last(requests.totals)?.get('filter[categories][]')).toBe('SHOPPING');
  });

  test("a day header shows only its own filter's total, none while it loads", async ({page}) => {
    const requests = await mockLedger(page, history());
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto(`/transactions?cashFlows=${encodeURIComponent('["SPENDING"]')}`);
    const firstDay = ledger(page).getByRole('region').first();
    await expect(firstDay.getByTestId('ledger-day-total')).toBeVisible();
    let releaseDays!: () => void;
    const daysHeld = new Promise<void>((resolve) => (releaseDays = resolve));
    await page.route('**/bank-transactions/day-totals?**', async (route) => {
      await daysHeld;
      await route.fallback();
    });
    await openTransactionFilter(page, 'Type');
    await page.getByRole('button', {name: 'Income', exact: true}).click();
    await closeTransactionFilters(page);
    try {
      await expect
        .poll(() => last(requests.list)?.getAll('filter[cashFlows][]'))
        .toEqual(['SPENDING', 'INCOME']);
      await expect(listRows(page)).toHaveCount(50);
      await expect(firstDay).toBeVisible();
      await expect(ledger(page).getByTestId('ledger-day-total')).toHaveCount(0);
    } finally {
      releaseDays();
    }
    await expect(firstDay.getByTestId('ledger-day-total')).toHaveText(/^Day total [-+]€/);
    await filterChip(page, 'Spending, Income').click();
    await expect.poll(() => textOf(summaryLine(page))).toBe(ALL_TOTALS);
  });

  test('the summary line follows the date filter and date links', async ({page}) => {
    const requests = await mockLedger(page, history());
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto('/transactions');
    const totals = summaryLine(page);
    await expect.poll(() => textOf(totals)).toBe(ALL_TOTALS);
    let releaseDated!: () => void;
    const datedHeld = new Promise<void>((resolve) => (releaseDated = resolve));
    await page.route('**/bank-transactions/totals?**', async (route) => {
      await datedHeld;
      await route.fallback();
    });
    try {
      const datePanel = await openTransactionFilter(page, 'Dates');
      await datePanel.getByRole('button', {name: 'This month', exact: true}).click();
      await closeTransactionFilters(page);
      await expect.poll(() => last(requests.list)?.get('filter[date][from]')).toBe('2026-11-01');
      expect(last(requests.list)?.get('filter[date][to]')).toBe('2026-11-10');
      await expect(listRows(page)).toHaveCount(6);
      await expect(listRows(page)).toContainText(
        [1, 2, 3, 4, 5, 6].map((n) => `Example Shop ${n}`),
      );
      expect(await textOf(totals)).toBe(ALL_TOTALS);
    } finally {
      releaseDated();
    }
    await expect.poll(() => textOf(totals)).toMatch(/ 6 transactions /);
    await expect(page.getByRole('button', {name: 'Dates: This month'})).toBeVisible();
    expect(last(requests.totals)?.get('filter[date][from]')).toBe('2026-11-01');
    expect(last(requests.totals)?.get('filter[date][to]')).toBe('2026-11-10');
    await page.goto(`/transactions?date=${encodeURIComponent(JSON.stringify({to: '2026-11-09'}))}`);
    await expect.poll(() => textOf(totals)).toMatch(/ 118 transactions /);
    await expect(page.getByRole('button', {name: 'Dates: Until 9 Nov 2026'})).toBeVisible();
    expect(last(requests.totals)?.get('filter[date][to]')).toBe('2026-11-09');
    expect(last(requests.totals)?.has('filter[date][from]')).toBe(false);
    expect(last(requests.list)?.get('filter[date][to]')).toBe('2026-11-09');
    expect(last(requests.list)?.has('filter[date][from]')).toBe(false);
    for (const [index, n] of [3, 4, 5, 6].entries())
      await expect(listRows(page).nth(index)).toContainText(`Example Shop ${n}`);
    for (const date of [
      {from: '2026-11-09', to: '2026-11-09'},
      {from: '2026-11-09T05:00:00.000Z', to: '2026-11-09T05:00:00.000Z'},
    ]) {
      requests.list.length = 0;
      requests.totals.length = 0;
      await page.goto(`/transactions?date=${encodeURIComponent(JSON.stringify(date))}`);
      await expect.poll(() => textOf(totals)).toMatch(/ 2 transactions /);
      await expect(page.getByRole('button', {name: 'Dates: 9 Nov 2026'})).toBeVisible();
      await expect.poll(() => last(requests.totals)?.get('filter[date][from]')).toBe('2026-11-09');
      expect(last(requests.list)?.get('filter[date][from]')).toBe('2026-11-09');
      expect(last(requests.list)?.get('filter[date][to]')).toBe('2026-11-09');
      expect(last(requests.totals)?.get('filter[date][to]')).toBe('2026-11-09');
      await expect(listRows(page)).toHaveCount(2);
      await expect(listRows(page)).toContainText(['Example Shop 3', 'Example Shop 4']);
    }
    await page.goto(`/transactions?date=${encodeURIComponent(JSON.stringify({to: '2026-11-10'}))}`);
    await expect.poll(() => textOf(totals)).toBe(ALL_TOTALS);
    const sameFigures = await totals.elementHandle();
    await page.getByRole('button', {name: 'Dates: Until 10 Nov 2026'}).click();
    await filtersLayer(page).getByRole('button', {name: 'All time'}).click();
    await closeTransactionFilters(page);
    await expect.poll(() => textOf(totals)).toBe(ALL_TOTALS);
    expect(await sameFigures.evaluate((line) => line.isConnected)).toBe(true);
  });

  test('a filter that matches nothing shows no summary line', async ({page}) => {
    const requests = await mockLedger(page, history());
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto('/transactions');
    const totals = summaryLine(page);
    await expect.poll(() => textOf(totals)).toBe(ALL_TOTALS);
    let releaseEmpty!: () => void;
    const emptyHeld = new Promise<void>((resolve) => (releaseEmpty = resolve));
    await page.route('**/bank-transactions/totals?**', async (route) => {
      await emptyHeld;
      await route.fallback();
    });
    try {
      await openTransactionFilter(page, 'Category');
      await page.getByRole('option', {name: 'Education', exact: true}).click();
      await closeTransactionFilters(page);
      await expect(page.getByRole('heading', {name: 'No matches'})).toBeVisible();
      await expect(totals).toHaveCount(0);
    } finally {
      releaseEmpty();
    }
    await expect.poll(() => last(requests.totals)?.get('filter[categories][]')).toBe('EDUCATION');
    await expect(totals).toHaveCount(0);
  });
});

test('names the rows a total leaves out without an amount in the reporting currency, and lists them', async ({
  page,
}) => {
  const rows = history().map((candidate, index) =>
    index === 0 || index === 9 || index === 12
      ? {...candidate, currency: 'CHF', amount: '-30.00', amountInBaseCurrency: null}
      : candidate,
  );
  const requests = await mockLedger(page, rows);
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto(`/transactions?categories=${encodeURIComponent('["SHOPPING"]')}`);
  const totals = summaryLine(page);
  const allDates = 'In this view Spending €370.00 Income €0.00 Left over -€370.00 40 transactions';
  await expect
    .poll(() => textOf(totals))
    .toBe(`${allDates} · 3 transactions aren't included in EUR totals Newest first`);
  await expect(
    page.getByRole('link', {name: "3 transactions aren't included in EUR totals"}),
  ).toBeVisible();

  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/bank-transactions/totals?**', async (route) => {
    await held;
    await route.fallback();
  });
  try {
    const datePanel = await openTransactionFilter(page, 'Dates');
    await datePanel.getByRole('button', {name: 'This month', exact: true}).click();
    await closeTransactionFilters(page);
    await expect.poll(() => last(requests.list)?.get('filter[date][from]')).toBe('2026-11-01');
    expect(last(requests.list)?.get('filter[date][to]')).toBe('2026-11-10');
    expect(last(requests.list)?.getAll('filter[categories][]')).toEqual(['SHOPPING']);
    await expect(listRows(page)).toHaveCount(2);
    await expect(listRows(page)).toContainText(['Example Shop 1', 'Example Shop 4']);
    await expect.poll(() => textOf(totals)).toBe(`${allDates} Newest first`);
    await expect(page.getByTestId('missing-base-amounts-link')).toHaveCount(0);
  } finally {
    release();
  }
  await expect
    .poll(() => textOf(totals))
    .toBe(
      "In this view Spending €10.00 Income €0.00 Left over -€10.00 2 transactions · 1 transaction isn't included in EUR totals Newest first",
    );
  expect(last(requests.totals)?.get('filter[date][from]')).toBe('2026-11-01');
  expect(last(requests.totals)?.get('filter[date][to]')).toBe('2026-11-10');
  expect(last(requests.totals)?.getAll('filter[categories][]')).toEqual(['SHOPPING']);
  const missing = page.getByRole('link', {name: "1 transaction isn't included in EUR totals"});

  await missing.click();

  await expect(page).toHaveURL(/baseAmount=MISSING/);
  expect(last(requests.list)?.getAll('filter[categories][]')).toEqual(['SHOPPING']);
  expect(last(requests.list)?.get('filter[baseAmount]')).toBe('MISSING');
  expect(last(requests.list)?.get('filter[date][from]')).toBe('2026-11-01');
  expect(last(requests.list)?.get('filter[date][to]')).toBe('2026-11-10');
  await expect(listRows(page)).toHaveCount(1);
  await expect(listRows(page)).toContainText('Example Shop 1');
  await expect(totals.getByText(/^\d+ transactions?( ·|$)/)).toHaveText('1 transaction');
  expect(last(requests.totals)?.get('filter[baseAmount]')).toBe('MISSING');
  expect(last(requests.totals)?.get('filter[date][from]')).toBe('2026-11-01');
  expect(last(requests.totals)?.get('filter[date][to]')).toBe('2026-11-10');
  expect(last(requests.totals)?.getAll('filter[categories][]')).toEqual(['SHOPPING']);
  await expect(page.getByTestId('missing-base-amounts-link')).toHaveCount(0);
  await filterChip(page, 'Not in EUR totals').click();
  await expect(page).not.toHaveURL(/baseAmount/);
  await expect(totals.getByText(/^\d+ transactions?( ·|$)/)).toHaveText(/^2 transactions/);
});

test('opens a row in the rail beside the list, lists the uncategorized rows from the count by the title and settles them by picking a category, and keeps chips in the address', async ({
  page,
}) => {
  const rows = history();
  rows[4] = {...rows[4], displayDescription: rows[1].displayDescription};
  const requests = await mockLedger(page, rows);
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/transactions');
  await expect(listRows(page)).toHaveCount(50);
  await expect.poll(() => textOf(summaryLine(page))).toBe(ALL_TOTALS);
  const fullList = await boxOf(ledger(page));

  const opened = page.getByTestId(`bank-transaction-row-${rows[2].id}`).getByRole('button');
  await opened.click();
  await expect(page).toHaveURL(new RegExp(`transactionId=${rows[2].id}`));
  const rail = page.getByRole('complementary', {name: 'Transaction details'});
  await expect(rail.getByRole('heading', {name: 'Example Shop 3'})).toBeVisible();
  await expect(opened).toHaveAttribute('aria-current', 'true');
  await expect
    .poll(async () => {
      const [list, railBox, pageRight] = await Promise.all([
        boxOf(ledger(page)),
        boxOf(rail),
        page.evaluate(() => document.body.getBoundingClientRect().right),
      ]);
      return {
        beside: railBox.x >= list.x + list.width,
        sameList: list.width === fullList.width,
        inView:
          railBox.y >= 0 &&
          railBox.y + railBox.height <= 900 &&
          railBox.x + railBox.width <= pageRight,
      };
    })
    .toEqual({beside: true, sameList: true, inView: true});
  await expect(summaryLine(page)).toHaveCount(0);
  await page.reload();
  await expect(rail.getByRole('heading', {name: 'Example Shop 3'})).toBeVisible();
  await page.getByTestId(`bank-transaction-row-${rows[3].id}`).getByRole('button').click();
  await expect(rail.getByRole('heading', {name: 'Example Shop 4'})).toBeVisible();
  await rail.getByRole('button', {name: 'Close transaction details'}).click();
  await expect(page).not.toHaveURL(/transactionId/);
  await expect(rail).toHaveCount(0);
  await expect.poll(async () => (await boxOf(ledger(page))).width).toBe(fullList.width);

  await expect(transactionsUncategorized(page, 3)).toBeVisible();
  await expect(uncategorizedChip(page)).toHaveText('3 uncategorized');
  await page.goto('/transactions?needsAttention=true');
  await expect(page).toHaveURL(/[?&]uncategorized=true/);
  await expect(page).not.toHaveURL(/needsAttention/);
  await expect(listRows(page)).toHaveCount(3);
  await filterChip(page, 'Uncategorized').click();
  await expect(page).not.toHaveURL(/uncategorized/);
  await showUncategorized(page);
  await expect(page).toHaveURL(/uncategorized=true/);
  await expect(filterChip(page, 'Uncategorized')).toBeVisible();
  await expect(uncategorizedChip(page)).toHaveCount(0);
  await expect(listRows(page)).toHaveCount(3);
  expect(last(requests.list)?.get('filter[uncategorized]')).toBe('true');
  await expect(summaryLine(page)).toContainText('3 transactions');
  for (const index of [1, 4, 5])
    await expect(
      page.getByTestId(`bank-transaction-row-${rows[index].id}`).getByTestId('ledger-row-category'),
    ).toHaveText('Uncategorized');

  await page.getByTestId(`bank-transaction-row-${rows[1].id}`).getByRole('button').click();
  const category = rail.getByRole('combobox', {name: 'Transaction category'});
  await expect(category).toHaveText('Choose a category');
  await expect(rail.getByTestId('bank-transaction-category-status')).toHaveText('Uncategorized');
  await expect(page.getByRole('button', {name: /Looks right|Mark checked/})).toHaveCount(0);
  await category.click();
  await expect(category).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('option', {name: 'Uncategorized'})).toHaveCount(0);
  await page.getByPlaceholder('Search categories…').fill('groc');
  await expect(page.getByRole('option')).toHaveText(['Groceries']);
  await page.getByRole('option', {name: 'Groceries', exact: true}).click();
  const step = rail.getByRole('region', {
    name: 'Move the other Example Shop 2 payment to Groceries too?',
  });
  let releaseRefresh!: () => void;
  const refreshHeld = new Promise<void>((resolve) => (releaseRefresh = resolve));
  await page.route('**/bank-transactions?**', async (route) => {
    if (requests.writes.length > 0) await refreshHeld;
    await route.fallback();
  });
  await step.getByRole('button', {name: 'Move both to Groceries', exact: true}).click();
  try {
    await expect.poll(() => requests.writes.length).toBe(1);
    await expect(page.getByTestId(`bank-transaction-row-${rows[1].id}`)).toHaveCount(0);
  } finally {
    releaseRefresh();
  }
  await expect(step).toBeHidden();
  await expect(category).toHaveText('Groceries');
  expect(requests.writes).toEqual([
    {id: rows[1].id, category: 'GROCERIES', applyToTransactionIds: [rows[4].id]},
  ]);
  await expect(listRows(page)).toHaveCount(1);
  await expect(transactionsUncategorized(page, 1)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page).not.toHaveURL(/transactionId/);

  await page.getByTestId(`bank-transaction-row-${rows[5].id}`).getByRole('button').click();
  await expect(rail.getByRole('heading', {name: 'Example Shop 6'})).toBeVisible();
  await filterChip(page, 'Uncategorized').click();
  await expect(page).not.toHaveURL(/uncategorized/);
  await expect(listRows(page)).toHaveCount(50);
  await expect(rail.getByRole('heading', {name: 'Example Shop 6'})).toBeVisible();
  await rail.getByRole('button', {name: 'Close transaction details'}).click();
  await expect(page).not.toHaveURL(/transactionId/);
  await expect(filterChip(page, 'Uncategorized')).toHaveCount(0);
  await expect(uncategorizedChip(page)).toHaveText('1 uncategorized');
  await expect.poll(() => textOf(summaryLine(page))).toBe(ALL_TOTALS);

  const menu = await openTransactionFilter(page, 'Category');
  await expect(menu.getByRole('option', {name: 'Uncategorized'})).toHaveCount(0);
  await page.getByRole('option', {name: 'Shopping', exact: true}).click();
  await closeTransactionFilters(page);
  await expect(page).toHaveURL(/categories=%5B%22SHOPPING%22%5D/);
  await expect.poll(() => textOf(summaryLine(page))).toBe(SHOPPING_TOTALS);
  expect(last(requests.dayTotals)?.get('filter[categories][]')).toBe('SHOPPING');
  await page.reload();
  await expect(filterChip(page, 'Shopping')).toBeVisible();
  await filterChip(page, 'Shopping').click();
  await expect(page).not.toHaveURL(/categories=/);
  await expect.poll(() => textOf(summaryLine(page))).toBe(ALL_TOTALS);
});

test('on a desktop, Categorize is a narrow dialog: suggestions first, picked by number, and the other payments picked one by one', async ({
  page,
}) => {
  const longDescription = Array.from(
    {length: 10},
    (_, line) => `SEPA Overboeking ${line + 1} Example Shop Omschrijving: order 0000${line}`,
  ).join('\n');
  const rows = history().map((candidate) => ({...candidate, description: longDescription}));
  rows[1] = {...rows[1], categorySuggestions: ['GROCERIES', 'EATING_OUT']};
  rows[4] = {...rows[4], displayDescription: rows[1].displayDescription};
  rows[7] = {...rows[7], displayDescription: rows[1].displayDescription};
  const requests = await mockLedger(page, rows);
  await page.setViewportSize({width: 1440, height: 900});
  await storeTheme(page, 'light');
  await page.goto('/transactions?uncategorized=true');
  await expectTheme(page, 'light');
  await expect(listRows(page)).toHaveCount(3);
  await page.getByRole('button', {name: 'Categorize', exact: true}).click();
  const walk = page.getByTestId('categorize-one-by-one');
  await expect(walk).toHaveRole('dialog');
  const progress = walk.getByTestId('one-by-one-progress');
  await expect(progress).toHaveText('1 of 3');
  const walkCard = walk.getByTestId('one-by-one-card');
  await animationsSettled(walk);
  await expectOnCard(walk);
  await storeTheme(page, 'dark');
  await page.reload();
  await expectTheme(page, 'dark');
  await expect(progress).toHaveText('1 of 3');
  await animationsSettled(walk);
  await expectOnCard(walk);
  const categories = walk.getByRole('group', {name: 'Categories'});
  await expect(categories.getByRole('list', {name: 'Suggested'}).getByRole('button')).toHaveText([
    'Groceries',
    'Eating out',
  ]);
  const everyday = categories.getByRole('list', {name: 'Categories'}).getByRole('button');
  const [walkBox, cardBox, descriptionBox, first, second] = await Promise.all([
    boxOf(walk),
    boxOf(walkCard),
    boxOf(walk.getByTestId('one-by-one-description')),
    boxOf(everyday.nth(0)),
    boxOf(everyday.nth(1)),
  ]);
  expect(walkBox.width).toBeLessThan(500);
  expect(descriptionBox.height).toBeLessThanOrEqual(44);
  expect(second.x).toBe(first.x);
  expect(second.y).toBeGreaterThan(first.y);
  const categoriesBox = categories.locator('[data-radix-scroll-area-viewport]');
  await categoriesBox.hover();
  await page.mouse.wheel(0, 200);
  await expect.poll(() => categoriesBox.evaluate((box) => box.scrollTop)).toBeGreaterThan(0);
  expect((await boxOf(walkCard)).y).toBe(cardBox.y);
  await page.keyboard.press('ArrowRight');
  await expect(progress).toHaveText('2 of 3');
  await page.keyboard.press('ArrowLeft');
  await expect(progress).toHaveText('1 of 3');
  await expect(walk.getByRole('button', {name: 'Close Categorize'})).not.toBeFocused();
  const search = walk.getByRole('searchbox', {name: 'Search categories'});
  await search.fill('tax');
  await expect(categories.getByRole('list', {name: 'Suggested'})).toHaveCount(0);
  await categories.getByRole('button', {name: 'Taxes and government'}).focus();
  await page.keyboard.press('2');
  await search.fill('');
  await expect(categories.getByRole('list', {name: 'Suggested'})).toBeVisible();
  expect(requests.writes).toEqual([]);
  await walk.getByTestId('one-by-one-card').click();
  await page.keyboard.press('2');
  const asking = walk.getByRole('region', {
    name: 'Move other Example Shop 2 payments to Eating out too?',
  });
  await expect(asking).toBeVisible();
  await expect(walkCard).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(asking).toHaveCount(0);
  await expect(walk).toBeVisible();
  expect(requests.writes).toEqual([]);
  await page.keyboard.press('2');
  await expect(asking.getByRole('button', {name: 'Move all 2 to Eating out'})).toBeVisible();
  await asking.getByRole('checkbox', {name: 'Groceries to Eating out'}).click();
  await asking.getByRole('button', {name: 'Move 1 to Eating out'}).click();
  await expect(progress).toHaveText('3 of 3');
  expect(requests.writes).toEqual([
    {id: rows[1].id, category: 'EATING_OUT', applyToTransactionIds: [rows[4].id]},
  ]);
  const done = walk.getByRole('region', {name: 'All done'});
  for (let step = 0; step < 3 && !(await done.isVisible()); step++)
    await page.keyboard.press('ArrowRight');
  await expect(done).toBeVisible();
  await page.setViewportSize({width: 1440, height: 320});
  await expect
    .poll(() =>
      done.evaluate((element) => {
        let scroller = element.parentElement;
        while (scroller && scroller.scrollHeight <= scroller.clientHeight)
          scroller = scroller.parentElement;
        return (
          scroller?.parentElement?.querySelector(':scope > [data-orientation=vertical]') != null
        );
      }),
    )
    .toBe(true);
  await page.setViewportSize({width: 1440, height: 900});
  await page.keyboard.press('Escape');
  await expect(walk).toHaveCount(0);
  await expect(listRows(page)).toHaveCount(1);
  await page.goBack();
  await expect(page).not.toHaveURL(/\/transactions/);
});

test('one Close leaves the rail and keeps a list changed beside it, after a link to a row or a link inside its details', async ({
  page,
}) => {
  // WebKit: runs these animations slowly enough to pass the default timeout.
  test.slow();
  const rows = history();
  const leg = (from: Row, to: Row): Row => ({
    ...from,
    cashFlowTreatment: 'INTERNAL',
    category: null,
    ownTransfer: {
      evidence: 'IBAN',
      counterpart: {
        id: to.id,
        bankName: to.bankName,
        bankAccountName: to.bankAccountName,
        bankAccountAlias: to.bankAccountAlias,
        amount: to.amount,
        currency: to.currency,
        bookingDate: to.bookingDate,
      },
    },
  });
  [rows[2], rows[3]] = [leg(rows[2], rows[3]), leg(rows[3], rows[2])];
  await mockLedger(page, rows);
  await mockJson(page, '**/bank-connections/aspsps', []);
  await page.setViewportSize({width: 1440, height: 900});
  const rail = page.getByRole('complementary', {name: 'Transaction details'});

  const close = rail.getByRole('button', {name: 'Close transaction details'});

  await page.goto(`/transactions?transactionId=${rows[2].id}`);
  await expect(rail.getByRole('heading', {name: 'Example Shop 3'})).toBeVisible();
  await page.getByTestId(`bank-transaction-row-${rows[0].id}`).getByRole('button').click();
  await expect(rail.getByRole('heading', {name: 'Example Shop 1'})).toBeVisible();
  await page.reload();
  await expect(rail.getByRole('heading', {name: 'Example Shop 1'})).toBeVisible();
  await close.click();
  await expect(page).not.toHaveURL(/transactionId/);
  await expect.poll(() => textOf(summaryLine(page))).toBe(ALL_TOTALS);

  await page.goto(`/transactions?transactionId=${rows[2].id}`);
  await expect(rail.getByRole('heading', {name: 'Example Shop 3'})).toBeVisible();
  await showUncategorized(page);
  await expect(listRows(page)).toHaveCount(3);
  await page.reload();
  await expect(rail.getByRole('heading', {name: 'Example Shop 3'})).toBeVisible();
  await page.setViewportSize({width: 1440, height: 300});
  const scroller = pageScroller(page);
  await scroller.evaluate((element) => element.scrollTo(0, element.scrollHeight));
  expect(await scroller.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await close.click();
  await expect(rail).toBeHidden();
  await animationsSettled(listRows(page).first());
  expect(await scroller.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await page.setViewportSize({width: 1440, height: 900});
  await expect(page).toHaveURL(/uncategorized=true/);
  await expect(summaryLine(page)).toContainText('3 transactions');

  await filterChip(page, 'Uncategorized').click();
  await page.getByTestId(`bank-transaction-row-${rows[2].id}`).getByRole('button').click();
  await expect(rail.getByRole('heading', {name: 'Example Shop 3'})).toBeVisible();
  await showUncategorized(page);
  await expect(listRows(page)).toHaveCount(3);
  await rail.getByTestId('movement-counterpart').click();
  await expect(rail.getByRole('heading', {name: 'Example Shop 4'})).toBeVisible();
  await close.click();
  await expect(page).not.toHaveURL(/transactionId/);
  await expect(filterChip(page, 'Uncategorized')).toBeVisible();
});

test('with every transaction categorized, the title shows no count and a link to the uncategorized rows says all categorized', async ({
  page,
}) => {
  await mockLedger(
    page,
    history().map((candidate) =>
      uncategorized(candidate)
        ? {...candidate, category: 'GROCERIES', categoryStatus: 'COMPLETED'}
        : candidate,
    ),
  );
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/transactions');
  await expect(listRows(page)).toHaveCount(50);
  await expect(page.getByRole('link', {name: 'Transactions', exact: true}).first()).toBeVisible();
  await expect(uncategorizedChip(page)).toHaveCount(0);
  await page.goto('/transactions?uncategorized=true');
  await expect(page.getByRole('heading', {name: 'All categorized'})).toBeVisible();
  await expect(page.getByRole('button', {name: 'Categorize', exact: true})).toHaveCount(0);
  await expect(listRows(page)).toHaveCount(0);
});

test('a row that keeps its category says when its re-check failed; a row skipped with AI categorization off shows its source, or Uncategorized without a category', async ({
  page,
}) => {
  const rows = history();
  const kept = {category: 'GROCERIES', categoryStatus: 'FAILED', categorySource: 'AI'} as const;
  rows[2] = {...rows[2], ...kept};
  rows[3] = {...rows[3], ...kept, categoryStatus: 'SKIPPED'};
  rows[6] = {...rows[6], category: null, categoryStatus: 'SKIPPED', categorySource: null};
  await mockLedger(page, rows);
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/transactions');
  const rail = page.getByRole('complementary', {name: 'Transaction details'});
  const status = rail.getByTestId('bank-transaction-category-status');

  await page.getByTestId(`bank-transaction-row-${rows[2].id}`).getByRole('button').click();
  await expect(rail.getByRole('combobox', {name: 'Transaction category'})).toHaveText('Groceries');
  await expect(status).toHaveText('Categorization failed. Choose a category.');
  const field = rail.getByRole('combobox', {name: 'Transaction category'});
  await animationsSettled(rail);
  const [statusBox, fieldBox] = [await boxOf(status), await boxOf(field)];
  expect(statusBox.y).toBeGreaterThanOrEqual(fieldBox.y + fieldBox.height);
  expect(statusBox.width).toBeGreaterThan(100);

  await page.getByTestId(`bank-transaction-row-${rows[3].id}`).getByRole('button').click();
  await expect(rail.getByRole('heading', {name: 'Example Shop 4'})).toBeVisible();
  await expect(rail.getByRole('combobox', {name: 'Transaction category'})).toHaveText('Groceries');
  await expect(status).toHaveText('Suggested by AI');

  const skipped = page.getByTestId(`bank-transaction-row-${rows[6].id}`);
  await expect(skipped).not.toContainText('Categorization failed');
  await skipped.getByRole('button').click();
  await expect(rail.getByRole('heading', {name: 'Example Shop 7'})).toBeVisible();
  await expect(status).toHaveText('Uncategorized');
  await expect(rail).not.toContainText('Categorization failed');
});

test('rows past the AI allowance say Waiting under a note with their count and date, which can be closed, list from its Show button, and can be categorized one at a time until each gets a category', async ({
  page,
}) => {
  const rows = history();
  const waiting = (index: number, categoryWaitingUntil: string) =>
    (rows[index] = {
      ...rows[index],
      category: null,
      categoryStatus: 'PENDING',
      categoryWaitingUntil,
    });
  waiting(2, '2026-12-03');
  waiting(3, '2027-01-15');
  rows[6] = {...rows[6], category: null, categoryStatus: 'PENDING'};
  const requests = await mockLedger(page, rows);
  const note = page.getByTestId('waiting-note');
  const waitingChip = filterChip(page, 'Waiting');
  const listed = page.getByTestId(/^bank-transaction-row-/);
  const row = (index: number) => page.getByTestId(`bank-transaction-row-${rows[index].id}`);

  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/transactions');
  await expect(note.getByRole('heading')).toHaveText(
    '2 transactions are over the AI limit and will be categorized from 3 Dec.',
  );
  await expect(note).toContainText('You can choose their categories yourself now. AI allowance');
  const [titleRow, shown] = await Promise.all([
    boxOf(page.getByTestId('transactions-toolbar')),
    boxOf(note),
  ]);
  expect(shown.y).toBeGreaterThanOrEqual(titleRow.y + titleRow.height);
  await expect(note.getByRole('link', {name: 'AI allowance'})).toHaveAttribute(
    'href',
    '/settings/categories',
  );
  await expect(row(2).getByTestId('ledger-row-category')).toHaveText('Waiting');
  await expect(row(3).getByTestId('ledger-row-category')).toHaveText('Waiting');
  await expect(row(6).getByTestId('ledger-row-category')).toHaveText('Categorizing…');
  await expect(transactionsUncategorized(page, 3)).toBeVisible();

  await note.getByRole('button', {name: 'Show'}).click();
  await expect(page).toHaveURL(/waiting=true/);
  await expect(waitingChip).toBeVisible();
  await expect(note.getByRole('button', {name: 'Show'})).toHaveCount(0);
  await expect(listed).toHaveCount(2);
  expect(requests.list.some((params) => params.get('filter[waiting]') === 'true')).toBe(true);
  await expect(note).toBeVisible();

  await page.getByRole('button', {name: 'Categorize', exact: true}).click();
  const walk = page.getByTestId('categorize-one-by-one');
  await expect(walk.getByTestId('one-by-one-progress')).toHaveText('1 of 2');
  expect(last(requests.list)?.get('filter[waiting]')).toBe('true');
  expect(last(requests.list)?.has('filter[uncategorized]')).toBe(false);
  await expect(
    walk.getByRole('group', {name: 'Categories'}).getByRole('list', {name: 'Suggested'}),
  ).toHaveCount(0);
  await walk.getByRole('button', {name: 'Skip for now'}).click();
  await walk.getByRole('button', {name: 'Skip for now'}).click();
  await expect(walk).toContainText('0 sorted · 2 skipped, still waiting');
  await walk.getByRole('button', {name: 'Back to Transactions'}).click();
  await expect(walk).toBeHidden();
  await expect(listed).toHaveCount(2);

  await row(2).getByRole('button').click();
  const rail = page.getByRole('complementary', {name: 'Transaction details'});
  await expect(rail.getByTestId('bank-transaction-category-status')).toHaveText(
    'Waiting until 3 Dec',
  );
  await rail.getByRole('combobox', {name: 'Transaction category'}).click();
  await page.getByRole('option', {name: 'Groceries', exact: true}).click();
  await expect(listed).toHaveCount(1);
  await expect(note.getByRole('heading')).toHaveText(
    '1 transaction is over the AI limit and will be categorized from 15 Jan 2027.',
  );
  await rail.getByRole('button', {name: 'Close transaction details'}).click();

  await note.getByRole('button', {name: 'Close'}).click();
  await expect(note).toHaveCount(0);
  await page.reload();
  await expect(listed).toHaveCount(1);
  await expect(note).toHaveCount(0);

  waiting(5, '2027-02-10');
  await page.reload();
  await expect(listed).toHaveCount(2);
  await expect(note).toHaveCount(0);
  rows[3] = {
    ...rows[3],
    category: 'GROCERIES',
    categoryStatus: 'COMPLETED',
    categoryWaitingUntil: null,
  };
  await page.reload();
  await expect(listed).toHaveCount(1);
  await expect(note).toHaveCount(0);
  rows[5] = {
    ...rows[5],
    category: 'GROCERIES',
    categoryStatus: 'COMPLETED',
    categoryWaitingUntil: null,
  };
  waiting(4, '2027-03-01');
  await page.reload();
  await expect(note.getByRole('heading')).toHaveText(
    '1 transaction is over the AI limit and will be categorized from 1 Mar 2027.',
  );

  await page.setViewportSize({width: 390, height: 844});
  await expect(row(4).getByTestId('ledger-row-meta')).toHaveText(/^Waiting/);
  await expectNoHorizontalOverflow(page);
  await row(4).getByRole('checkbox').click();
  await page
    .getByRole('toolbar', {name: 'Selected transactions'})
    .getByRole('button', {name: 'Category'})
    .click();
  await page.getByTestId('bulk-category-sheet').getByRole('button', {name: 'Groceries'}).click();
  await page.getByTestId('bulk-category-step').getByRole('button', {name: 'Change 1'}).click();
  await expect(listed).toHaveCount(0);
  expect(requests.bulkWrites).toEqual([
    {transactionIds: [rows[4].id], category: 'GROCERIES', scope: 'SELECTED'},
  ]);
  await waitingChip.click();
  await expect(waitingChip).toHaveCount(0);
  await expect(page).not.toHaveURL(/waiting=/);
});

test.describe('on a scaled display', () => {
  test.use({deviceScaleFactor: 1.25});

  for (const width of [1440, 1000]) {
    test(`at ${width}px the Filters pop-up lists each filter with what is picked, opens one in its place with Back, and keeps on screen with its options scrolling under a fixed search`, async ({
      page,
    }) => {
      await mockLedger(page, history(), {accounts: 'several'});
      await page.setViewportSize({width, height: 700});
      await page.goto('/transactions');
      const layer = await openFilters(page);
      await expect(layer).toHaveAttribute('data-layer', 'popover');
      await animationsSettled(layer);
      const edges = async () => {
        const box = await boxOf(layer);
        return {top: box.y, bottom: box.y + box.height, left: box.x, right: box.x + box.width};
      };
      const facets = layer.locator('[data-facet]');
      await expect(facets).toContainText([
        'Dates',
        'Merchant',
        'Category',
        'Amount',
        'Account',
        'Type',
        'Tags',
      ]);
      await layer.getByRole('button', {name: 'More filters and sorting'}).click();
      await expect(facets.last()).toContainText('Sort byNewest first');

      const category = await openTransactionFilter(page, 'Category');
      const search = category.getByRole('combobox', {name: 'Find category'});
      const searchTop = (await boxOf(search)).y;
      const option = category.getByRole('option', {name: 'Transfer out', exact: true});
      await category.getByRole('option').first().hover();
      await page.mouse.wheel(0, 2000);
      await expect(option).toBeInViewport();
      expect((await boxOf(search)).y).toBeCloseTo(searchTop, 0);
      const box = await edges();
      expect(box.top).toBeGreaterThanOrEqual(0);
      expect(box.bottom).toBeLessThanOrEqual(700);
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(width);
      await option.click();
      await category.getByRole('option', {name: 'Home improvement', exact: true}).click();
      await category.getByRole('button', {name: 'Back', exact: true}).click();
      await expect(layer.locator('[data-facet="categories"]')).toContainText('Transfer out +1');
      expect(await layer.locator('[data-facet="categories"]').evaluate(childrenInside)).toBe(true);

      const accounts = await openTransactionFilter(page, 'Account');
      await expect(accounts.locator('[aria-pressed]')).toHaveCount(2);
      await expect(accounts.getByRole('combobox')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(layer.getByRole('heading', {name: 'Filters', level: 2})).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(layer).toBeHidden();
      await expect(page).not.toHaveURL(/categories=/);
    });
  }
});

test('with more than eight bank accounts, the Account filter narrows them from a search box', async ({
  page,
}) => {
  await mockLedger(page, history());
  await mockBankConnections(page, [
    {
      ...connection('one'),
      bankAccounts: Array.from({length: 9}, (_, index) => ({
        ...CURRENT_ACCOUNT,
        id: `00000000-0000-4000-8000-0000000007${String(index).padStart(2, '0')}`,
        name: `Example account ${index + 1}`,
        details: `Example account ${index + 1}`,
      })),
    },
  ]);
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/transactions');
  const panel = await openTransactionFilter(page, 'Account');
  await expect(panel.getByRole('option')).toHaveCount(9);
  await panel.getByRole('combobox', {name: 'Find account'}).fill('account 7');
  await expect(panel.getByRole('option')).toHaveText([/Example account 7$/]);
  await panel.getByRole('option').click();
  await closeTransactionFilters(page);
  expect(JSON.parse(new URL(page.url()).searchParams.get('bankAccountIds')!)).toEqual([
    '00000000-0000-4000-8000-000000000706',
  ]);
});

const merchantGroup = (letter: string, name: string): MerchantGroup => ({
  id: `k_${letter.repeat(32)}`,
  name,
  kind: 'MERCHANT',
  logoUrl: null,
  spent: '120.00',
  received: '0.00',
  count: 12,
  lastDate: '2026-11-10',
  baseCurrency: 'EUR',
  paid: '120.00',
  refunded: '0.00',
  paymentCount: 12,
  averagePayment: '10.00',
  firstDate: '2026-01-10',
  firstPaymentDate: '2026-01-10',
  lastPaymentDate: '2026-11-10',
  excluded: {missingBaseAmount: 0},
  variants: [],
});

test('a merchant picked in Filters is named in the sheet and on its chip before its own lookup answers, and one set by a link once it has', async ({
  page,
}) => {
  await mockLedger(page, history());
  const merchants = [merchantGroup('c', 'Example Bakery'), merchantGroup('d', 'Example Bookshop')];
  await page.route(/\/merchants\?/, (route) =>
    fulfillJson(route, {baseCurrency: 'EUR', merchants, total: merchants.length}),
  );
  const lookups: Array<() => void> = [];
  await page.route(/\/merchants\/k_[cd]{32}$/, async (route) => {
    await new Promise<void>((resolve) => lookups.push(resolve));
    await fulfillJson(
      route,
      merchants.find(({id}) => route.request().url().endsWith(id)),
    );
  });
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/transactions');
  const chips = page.getByTestId('bank-transaction-filter-chips').locator('[data-filter-chip]');
  try {
    const panel = await openTransactionFilter(page, 'Merchant');
    await panel.getByRole('option', {name: 'Example Bakery', exact: true}).click();
    await expect(panel.locator('[data-facet="merchantGroup"]')).toContainText('Example Bakery');
    await closeTransactionFilters(page);
    await expect(chips).toHaveText(['Example Bakery']);
    expect(lookups.length).toBeGreaterThan(0);
    while (lookups.length > 0) lookups.shift()!();

    await page.goto(`/transactions?merchantGroup=${merchants[1].id}`);
    await expect.poll(() => lookups.length).toBe(1);
    await expect(chips).toHaveText(['One merchant']);
    lookups.shift()!();
    await expect(chips).toHaveText(['Example Bookshop']);
  } finally {
    for (const release of lookups) release();
  }
});

test('a merchant set by a link is listed once and ticked in Filters, also when the list leaves it out, and Reset removes the filter', async ({
  page,
}) => {
  await mockLedger(page, history());
  const listed = [merchantGroup('c', 'Example Bakery'), merchantGroup('d', 'Example Bookshop')];
  const payer = {...merchantGroup('e', 'Example Payer'), spent: '0.00', received: '1200.00'};
  await page.route(/\/merchants\?/, (route) => {
    const search = new URL(route.request().url()).searchParams.get('search');
    const merchants = search
      ? [...listed, payer].filter(({name}) => name.toLowerCase().includes(search))
      : listed;
    return fulfillJson(route, {baseCurrency: 'EUR', merchants, total: 3});
  });
  let answer!: () => void;
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route(`**/merchants/${payer.id}`, async (route) => {
    await held;
    await fulfillJson(route, payer);
  });
  await mockJson(page, `**/merchants/${listed[1].id}`, listed[1]);
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto(`/transactions?merchantGroup=${payer.id}`);
  const panel = await openTransactionFilter(page, 'Merchant');
  const options = panel.getByRole('option');
  const ticked = panel.locator('[role="option"][aria-selected="true"]');
  try {
    await expect(panel.getByText('Loading merchants…')).toBeVisible();
  } finally {
    answer();
  }
  await expect(options).toHaveText(['Example Payer', 'Example Bakery', 'Example Bookshop']);
  await expect(ticked).toHaveText(['Example Payer']);

  const search = panel.getByRole('combobox', {name: 'Find merchant'});
  await search.fill('bak');
  await expect(options).toHaveText(['Example Bakery']);
  await search.fill('');
  await expect(ticked).toHaveText(['Example Payer']);
  await panel.getByRole('button', {name: 'Reset', exact: true}).click();
  await expect(ticked).toHaveCount(0);
  await closeTransactionFilters(page);
  await expect(page).not.toHaveURL(/merchantGroup/);
  await expect(page.getByTestId('bank-transaction-filter-chips')).toHaveCount(0);

  await page.goto(`/transactions?merchantGroup=${listed[1].id}`);
  await openTransactionFilter(page, 'Merchant');
  await expect(options).toHaveText(['Example Bakery', 'Example Bookshop']);
  await expect(ticked).toHaveText(['Example Bookshop']);
});

test('shows every filter in force as a removable chip, Home drills included, and Clear all removes them', async ({
  page,
}) => {
  const requests = await mockLedger(page, history());
  const params = new URLSearchParams({
    merchantGroup: `k_${'a'.repeat(32)}`,
    incomeSource: 'Example Employer',
    recurringSeriesKey: 'b'.repeat(32),
    categoryStatuses: JSON.stringify(['FAILED']),
    categories: JSON.stringify(['GROCERIES', 'SHOPPING', 'HEALTH']),
    date: JSON.stringify({from: '2026-10-03', to: '2026-10-20'}),
    baseAmount: 'PRESENT',
    search: 'Example',
    uncategorized: 'true',
  });
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto(`/transactions?${params}`);

  const chips = page.getByTestId('bank-transaction-filter-chips').locator('[data-filter-chip]');
  await expect(chips).toHaveText([
    'One merchant',
    'Groceries +2',
    'Uncategorized',
    'Categorization failed',
    'Included in EUR totals',
    'One recurring payment',
    'Example Employer',
  ]);
  await expect(page.getByRole('button', {name: 'Dates: 3 Oct 2026 – 20 Oct 2026'})).toBeVisible();
  await expect(
    page.getByTestId('transactions-toolbar').getByRole('button', {name: 'Filters · 7'}),
  ).toBeVisible();
  await expect(chips.getByRole('button', {name: /^Edit /})).toHaveText([
    'One merchant',
    'Groceries +2',
  ]);
  await expect(chips.getByRole('button', {name: /^Remove /})).toHaveCount(7);
  await expect(
    page.getByRole('button', {name: 'Remove category, Groceries, Shopping, Health'}),
  ).toBeVisible();
  await filterChip(page, 'One merchant').click();
  await expect(page).not.toHaveURL(/merchantGroup/);
  await expect.poll(() => last(requests.list)?.has('filter[merchantGroup]')).toBe(false);
  expect(last(requests.list)?.get('filter[incomeSource]')).toBe('Example Employer');
  await expect(chips).toHaveCount(6);
  await expect(page.getByRole('button', {name: /^Edit category, /})).toBeFocused();

  await page.setViewportSize({width: 390, height: 844});
  await expect(chips).toHaveCount(6);
  await expectNoHorizontalOverflow(page);
  await page.getByRole('button', {name: 'Clear all', exact: true}).click();
  await expect(chips).toHaveCount(0);
  await expect(page).toHaveURL(/search=Example/);
  await expect(page).toHaveURL(/[?&]date=/);
  await expect(page).not.toHaveURL(/[?&](categories|baseAmount|incomeSource|uncategorized)=/);
  await expect(page.getByRole('button', {name: 'Clear all', exact: true})).toHaveCount(0);

  await page.goto(
    `/transactions?${new URLSearchParams({incomeSource: 'INCOME:example employer'})}`,
  );
  await expect(chips).toHaveText(['example employer']);
});

test('on a phone, closing a transaction from a later page with Escape or Back lands on its row, in view and focused', async ({
  page,
}) => {
  const rows = history();
  await mockLedger(page, rows);
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/transactions');
  await expect(listRows(page)).toHaveCount(50);

  const far = page.getByTestId(`bank-transaction-row-${rows[64].id}`).getByRole('button');
  await listRows(page).first().getByRole('button').focus();
  await expect(async () => {
    await page.keyboard.press('PageDown');
    await expect(far).toBeInViewport({ratio: 1, timeout: 500});
  }).toPass();
  await far.click();
  const farSheet = page.getByRole('dialog', {name: 'Example Shop 65'});
  await expect(farSheet).toBeVisible();
  await animationsSettled(farSheet);
  await page.keyboard.press('Escape');
  await expect(farSheet).toBeHidden();
  await expect(far).toBeFocused();
  await expect(far).toBeInViewport({ratio: 1});

  await far.click();
  await expect(farSheet).toBeVisible();
  await animationsSettled(farSheet);
  await page.goBack();
  await expect(farSheet).toBeHidden();
  await expect(far).toBeFocused();
  await expect(far).toBeInViewport({ratio: 1});
});

test('on a phone, a row opens in a drawer a reload keeps, and the uncategorized rows are categorized one by one with a way back', async ({
  page,
}) => {
  const rows = history();
  rows[4] = {...rows[4], displayDescription: rows[1].displayDescription};
  const requests = await mockLedger(page, rows);
  await page.setViewportSize({width: 390, height: 844});
  await storeTheme(page, 'light');
  await page.goto('/transactions');
  await expectTheme(page, 'light');
  await expect(listRows(page)).toHaveCount(50);
  const strip = page.getByTestId('bank-transactions-summary-strip');
  await expect(uncategorizedChip(page)).toHaveText('3 uncategorized');
  await expect(strip).toHaveCount(0);
  await expect(page.getByRole('complementary')).toBeHidden();

  await page.getByTestId(`bank-transaction-row-${rows[2].id}`).getByRole('button').click();
  const sheet = page.getByRole('dialog', {name: 'Example Shop 3'});
  await expect(sheet).toBeVisible();
  await animationsSettled(sheet);
  await expectOnCard(sheet);
  await storeTheme(page, 'dark');
  await page.reload();
  await expect(sheet).toBeVisible();
  await expectTheme(page, 'dark');
  await animationsSettled(sheet);
  await expectOnCard(sheet);
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(page).not.toHaveURL(/transactionId/);

  const uncategorizedFilter = filterChip(page, 'Uncategorized');
  await showUncategorized(page);
  await expect(listRows(page)).toHaveCount(3);
  await expect.poll(() => textOf(strip)).toBe('3 transactions · Left over +€5.00');

  await page.getByRole('button', {name: 'Categorize', exact: true}).click();
  const walk = page.getByTestId('categorize-one-by-one');
  const progress = walk.getByTestId('one-by-one-progress');
  await expect(progress).toHaveText('1 of 3');
  await walk.getByRole('button', {name: 'Close Categorize'}).click();
  await expect(walk).toBeHidden();
  await page.goBack();
  await expect(uncategorizedFilter).toHaveCount(0);
  await expect(walk).toBeHidden();
  await page.goForward();
  await expect(uncategorizedFilter).toBeVisible();
  await expect(walk).toBeHidden();
  await page.getByRole('button', {name: 'Categorize', exact: true}).click();
  await expect(progress).toHaveText('1 of 3');
  await animationsSettled(walk);
  await expectOnCard(walk);
  const card = walk.getByTestId('one-by-one-card');
  await expect(card.getByRole('heading', {name: 'Example Shop 2'})).toBeVisible();
  const categories = walk.getByRole('group', {name: 'Categories'});
  await expect(categories.getByRole('listitem')).toHaveCount(
    BANK_TRANSACTION_CATEGORIES.length - 1,
  );
  await expect(categories.getByRole('listitem').first()).toHaveText('Housing and utilities');
  await expect(categories.getByRole('button', {name: 'Uncategorized'})).toHaveCount(0);
  await expect(categories.getByRole('list', {name: 'Suggested'})).toHaveCount(0);
  const search = walk.getByRole('searchbox', {name: 'Search categories'});
  await expect(search).not.toBeFocused();
  await search.fill('tax');
  await expect(categories.getByRole('listitem')).toHaveText(['Taxes and government']);
  await search.fill('');
  await expect(walk.getByRole('button', {name: 'Previous'})).toBeDisabled();
  await walk.getByRole('button', {name: 'Skip for now'}).click();
  await expect(progress).toHaveText('2 of 3');
  await expect(card.getByRole('heading', {name: 'Example Shop 2'})).toBeVisible();

  const groceries = categories.getByRole('button', {name: 'Groceries'});
  const question = (category: string) =>
    walk.getByRole('region', {
      name: `Move the other Example Shop 2 payment to ${category} too?`,
    });
  await groceries.click();
  await expect(question('Groceries')).toBeVisible();
  await expect(card).toBeVisible();
  await expect(categories).toHaveCount(0);
  await question('Groceries').getByRole('button', {name: 'Cancel'}).click();
  await expect(question('Groceries')).toHaveCount(0);
  await expect(groceries).not.toHaveAttribute('aria-current', 'true');
  await categories.getByRole('button', {name: 'Eating out'}).click();
  await expect(question('Eating out')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(question('Eating out')).toHaveCount(0);
  await expect(walk).toBeVisible();
  expect(requests.writes).toEqual([]);
  await groceries.click();
  await question('Groceries').getByRole('button', {name: 'Move both to Groceries'}).click();
  await expect(progress).toHaveText('3 of 3');
  expect(requests.writes).toEqual([
    {id: rows[4].id, category: 'GROCERIES', applyToTransactionIds: [rows[1].id]},
  ]);

  for (const position of ['2 of 3', '1 of 3']) {
    await walk.getByRole('button', {name: 'Previous'}).click();
    await expect(progress).toHaveText(position);
    await expect(card.getByRole('heading', {name: 'Example Shop 2'})).toBeVisible();
    await expect(groceries).toHaveAttribute('aria-current', 'true');
  }
  await walk.getByRole('button', {name: 'Next', exact: true}).click();
  await walk.getByRole('button', {name: 'Next', exact: true}).click();
  await expect(progress).toHaveText('3 of 3');
  expect(requests.writes).toHaveLength(1);

  await expect(card.getByRole('heading', {name: 'Example Shop 6'})).toBeVisible();
  await expect(categories.getByRole('listitem').first()).toHaveText('Income');
  await walk.getByRole('button', {name: 'Skip for now'}).click();

  await expect(walk.getByRole('heading', {name: 'All done'})).toBeVisible();
  await expect(walk).toContainText('2 sorted · 1 skipped, still uncategorized');
  await walk.getByRole('button', {name: 'Back to Transactions'}).click();
  await expect(walk).toBeHidden();
  await expect(transactionsUncategorized(page, 1)).toBeVisible();
  await expect(listRows(page)).toHaveCount(1);
  await expect(page.getByTestId(`bank-transaction-row-${rows[5].id}`)).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.goBack();
  await expect(uncategorizedFilter).toHaveCount(0);
  await expect(walk).toBeHidden();
  await expect(page).not.toHaveURL(/oneByOne/);
});

test('a link straight to Categorize closes to the uncategorized rows, leaving no entry Back would reopen', async ({
  page,
}) => {
  await mockLedger(page, history());
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/transactions');
  await expect(listRows(page)).toHaveCount(50);
  await page.goto('/transactions?uncategorized=true&oneByOne=true');
  const walk = page.getByTestId('categorize-one-by-one');
  await expect(walk.getByTestId('one-by-one-progress')).toHaveText('1 of 3');

  await walk.getByRole('button', {name: 'Close Categorize'}).click();
  await expect(walk).toBeHidden();
  await expect(page).not.toHaveURL(/oneByOne/);
  await expect(filterChip(page, 'Uncategorized')).toBeVisible();
  await expect(listRows(page)).toHaveCount(3);

  await page.goBack();
  await expect(page).not.toHaveURL(/uncategorized|oneByOne/);
  await expect(walk).toBeHidden();
  await expect(listRows(page)).toHaveCount(50);
});

test('on a phone, Categorize leaves a row it sent back for an AI re-check unsorted when Previous returns to it', async ({
  page,
}) => {
  const rows = history();
  rows[4] = {...rows[4], displayDescription: rows[1].displayDescription};
  const requests = await mockLedger(page, rows, {recheck: true});
  await page.setViewportSize({width: 390, height: 844});
  await storeTheme(page, 'light');
  await page.goto('/transactions');
  await expectTheme(page, 'light');
  await showUncategorized(page);
  await expect(listRows(page)).toHaveCount(3);
  await page.getByRole('button', {name: 'Categorize', exact: true}).click();
  const walk = page.getByTestId('categorize-one-by-one');
  const progress = walk.getByTestId('one-by-one-progress');
  await expect(progress).toHaveText('1 of 3');
  await animationsSettled(walk);
  await expectOnCard(walk);
  const groceries = walk
    .getByRole('group', {name: 'Categories'})
    .getByRole('button', {name: 'Groceries'});
  await walk.getByRole('button', {name: 'Skip for now'}).click();
  await expect(progress).toHaveText('2 of 3');
  await groceries.click();
  await walk
    .getByRole('region', {name: 'Let AI re-check the other Example Shop 2 payment?'})
    .getByRole('button', {name: 'Re-check the other one'})
    .click();
  await expect(progress).toHaveText('3 of 3');
  expect(requests.writes).toEqual([
    {id: rows[4].id, category: 'GROCERIES', applyToTransactionIds: [rows[1].id]},
  ]);
  await walk.getByRole('button', {name: 'Previous'}).click();
  await expect(progress).toHaveText('2 of 3');
  await expect(groceries).toHaveAttribute('aria-current', 'true');
  await walk.getByRole('button', {name: 'Previous'}).click();
  await expect(progress).toHaveText('1 of 3');
  await expect(groceries).not.toHaveAttribute('aria-current', 'true');
});

test('in Categorize, a rate-limited category preview is toasted once with the wait, and the row stays', async ({
  page,
}) => {
  await mockLedger(page, history());
  await page.route(/\/bank-transactions\/[\da-f-]{36}\/category-impact\?/, (route) =>
    fulfillJson(route, {retryAfterSeconds: 30}, 429),
  );
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/transactions');
  await showUncategorized(page);
  await expect(listRows(page)).toHaveCount(3);
  await page.getByRole('button', {name: 'Categorize', exact: true}).click();
  const walk = page.getByTestId('categorize-one-by-one');
  await walk
    .getByRole('group', {name: 'Categories'})
    .getByRole('button', {name: 'Groceries'})
    .click();

  const toast = page.locator('[data-sonner-toast]');
  await expect(toast).toContainText(
    "Couldn't preview the category changes. Nothing was saved. Try again.Too many requests for now. Try again in about 30 seconds.",
  );
  expect(await countAfterToasts(page, page.getByText(/Too many requests/))).toBe(1);
  await expect(walk.getByTestId('one-by-one-progress')).toHaveText('1 of 3');
});

test('on a phone, a failed save from the other-payments step is toasted once, and the step stays to try again', async ({
  page,
}) => {
  const rows = history();
  rows[4] = {...rows[4], displayDescription: rows[1].displayDescription};
  const requests = await mockLedger(page, rows);
  let failNext = true;
  await page.route(/\/bank-transactions\/[\da-f-]{36}\/category$/, async (route) => {
    if (!failNext) return route.fallback();
    failNext = false;
    await fulfillJson(route, {message: 'Internal server error'}, 500);
  });
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/transactions');
  await showUncategorized(page);
  await expect(listRows(page)).toHaveCount(3);
  await page.getByRole('button', {name: 'Categorize', exact: true}).click();
  const walk = page.getByTestId('categorize-one-by-one');
  const progress = walk.getByTestId('one-by-one-progress');
  await walk
    .getByRole('group', {name: 'Categories'})
    .getByRole('button', {name: 'Groceries'})
    .click();
  const question = walk.getByRole('region', {
    name: 'Move the other Example Shop 2 payment to Groceries too?',
  });
  await question.getByRole('button', {name: 'Move both to Groceries'}).click();
  const failure = "Couldn't save the transaction category. Try again.";
  await expect(page.getByText(failure).first()).toBeVisible();
  expect(await countAfterToasts(page, page.getByText(failure))).toBe(1);
  await expect(question).toBeVisible();
  await expect(progress).toHaveText('1 of 3');

  await question.getByRole('button', {name: 'Move both to Groceries'}).click();
  await expect(progress).toHaveText('3 of 3');
  expect(requests.writes).toEqual([
    {id: rows[1].id, category: 'GROCERIES', applyToTransactionIds: [rows[4].id]},
  ]);
});

test('Categorize goes on past the first hundred uncategorized rows until none is left', async ({
  page,
}) => {
  const payee = (index: number) => {
    if (index < 99) return 'Example Bulk';
    if (index === 99) return 'Example Single';
    return 'Example Later';
  };
  const rows = Array.from({length: 150}, (_, index) =>
    row(index, '2026-11-10', {
      category: 'NEEDS_REVIEW',
      displayDescription: payee(index),
    }),
  );
  await mockLedger(page, rows);
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/transactions?uncategorized=true');
  await page.getByRole('button', {name: 'Categorize', exact: true}).click();
  const walk = page.getByTestId('categorize-one-by-one');
  const progress = walk.getByTestId('one-by-one-progress');
  const card = walk.getByTestId('one-by-one-card');
  await expect(progress).toHaveText('1 of 150');

  await walk.getByRole('button', {name: 'Groceries'}).click();
  await walk.getByRole('button', {name: 'Move all 98 to Groceries'}).click();
  await expect(progress).toHaveText('100 of 150');
  await expect(card.getByRole('heading', {name: 'Example Single'})).toBeVisible();
  const failed = {count: 0, failing: true};
  await page.route('**/bank-transactions?**', (route) => {
    if (!failed.failing || !route.request().url().includes('uncategorized'))
      return route.fallback();
    failed.count++;
    return fulfillJson(route, {message: 'Synthetic rate limit'}, 429);
  });
  await walk.getByRole('button', {name: 'Skip for now'}).click();
  await expect(walk.getByText("Couldn't load the transactions to categorize")).toBeVisible();
  await expect(walk.getByRole('button', {name: 'Try again'})).toBeVisible();
  expect(failed.count).toBe(1);
  failed.failing = false;
  await walk.getByRole('button', {name: 'Try again'}).click();

  await expect(progress).toHaveText('101 of 150');
  await expect(card.getByRole('heading', {name: 'Example Later'})).toBeVisible();
  await walk.getByRole('button', {name: 'Groceries'}).click();
  await walk.getByRole('button', {name: 'Move all 49 to Groceries'}).click();
  await expect(walk.getByRole('heading', {name: 'All done'})).toBeVisible();
  await expect(walk).toContainText('149 sorted · 1 skipped, still uncategorized');
});

test('a later page that fails keeps the loaded rows and offers Try again at the end, which loads that page with no row twice or missed', async ({
  page,
}) => {
  const rows = history();
  await mockLedger(page, rows);
  const later = await failLaterPages(page, '**/bank-transactions?**', (params) => {
    const index = params.get('pagination[pageIndex]');
    return index && index !== '0' ? index : null;
  });
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/transactions');
  await expect(listRows(page)).toHaveCount(50);
  for (let turn = 0; turn < 10 && later.pages.length === 0; turn++)
    await wheelPage(listRows(page).first(), 3000);
  const end = page.locator('[data-list-end]');
  const tryAgain = end.getByRole('alert').getByRole('button', {name: 'Try again'});
  await expect(tryAgain).toBeVisible();
  await expect(listRows(page)).toHaveCount(50);
  await wheelPage(listRows(page).first(), -400);
  await wheelPage(listRows(page).first(), 3000);
  expect(new Set(later.pages)).toEqual(new Set(['1']));
  expect(await countAfterToasts(page, page.getByText(/Too many requests/))).toBeLessThanOrEqual(1);

  later.failing = false;
  await tryAgain.click();
  await expect(listRows(page)).toHaveCount(100);
  await expect(end.getByRole('alert')).toHaveCount(0);
  const shown = await listRows(page).evaluateAll((elements) =>
    elements.map((element) => element.getAttribute('data-testid')),
  );
  expect(shown).toEqual(rows.slice(0, 100).map(({id}) => `bank-transaction-row-${id}`));
});

for (const viewport of [
  {width: 320, height: 568},
  {width: 1440, height: 900},
]) {
  test(`Categorize keeps a worst-case transaction, its suggestions and its other payments in reach at ${viewport.width}px, at 150% text too`, async ({
    page,
  }) => {
    const rows: Row[] = worstCase().map((candidate, index) => ({
      ...candidate,
      category: index < 2 ? ('NEEDS_REVIEW' as const) : candidate.category,
      categoryStatus: 'COMPLETED' as const,
      categoryWaitingUntil: null,
      categorySuggestions:
        index < 2
          ? (
              ['TAXES_AND_GOVERNMENT', 'HOUSING_AND_UTILITIES', 'GIFTS_AND_DONATIONS'] as const
            ).slice()
          : [],
    }));
    for (let other = 0; other < 5; other++)
      rows.push(
        row(200 + other, '2026-10-01', {
          displayDescription: rows[0].displayDescription,
          amount: '-12345678.90',
          amountInBaseCurrency: '-12345678.90',
          category: other < 3 ? 'SHOPPING' : 'TAXES_AND_GOVERNMENT',
        }),
      );
    await mockLedger(page, rows, {accounts: 'several'});
    await page.setViewportSize(viewport);
    await page.goto('/transactions?uncategorized=true&oneByOne=true');
    const walk = page.getByTestId('categorize-one-by-one');
    const card = walk.getByTestId('one-by-one-card');
    await expect(walk.getByTestId('one-by-one-progress')).toHaveText('1 of 3');
    await animationsSettled(walk);
    const within = async (inner: Locator, outer: Locator) => {
      const [box, bounds] = await Promise.all([boxOf(inner), boxOf(outer)]);
      expect(box.x).toBeGreaterThanOrEqual(bounds.x - 0.5);
      expect(box.x + box.width).toBeLessThanOrEqual(bounds.x + bounds.width + 0.5);
      expect(box.y + box.height).toBeLessThanOrEqual(bounds.y + bounds.height + 0.5);
    };
    const runsPast = () =>
      walk.evaluate((root) => {
        const bounds = root.getBoundingClientRect();
        return Array.from(root.querySelectorAll<HTMLElement>('*'))
          .filter(
            (element) =>
              element.offsetParent !== null && !element.closest('.sr-only, [role=progressbar]'),
          )
          .filter((element) => {
            const box = element.getBoundingClientRect();
            return box.left < bounds.left - 1 || box.right > bounds.right + 1;
          })
          .map((element) => element.textContent.slice(0, 40));
      });
    const walking = async () => {
      expect(await runsPast()).toEqual([]);
      expect(await brokenAmounts(walk)).toEqual([]);
      const title = card.getByRole('heading');
      const amount = card.locator('.numeric').first();
      await within(card, walk);
      await within(amount, card);
      const [titleBox, amountBox] = await Promise.all([boxOf(title), boxOf(amount)]);
      expect(titleBox.x + titleBox.width).toBeLessThanOrEqual(amountBox.x);
      const suggested = walk.getByRole('list', {name: 'Suggested'}).getByRole('button');
      await expect(suggested).toHaveText([
        'Taxes and government',
        'Housing and utilities',
        'Gifts and donations',
      ]);
      await within(walk.getByRole('button', {name: 'Previous'}), walk);
      await within(walk.getByRole('button', {name: 'Skip for now'}), walk);
    };
    await walking();
    await atLargeText(page, walking);

    await walk
      .getByRole('list', {name: 'Suggested'})
      .getByRole('button', {name: 'Gifts and donations'})
      .click();
    const others = walk.getByTestId('category-impact');
    await expect(others.getByRole('heading', {level: 2})).toBeVisible();
    const asking = async () => {
      expect(await runsPast()).toEqual([]);
      expect(await brokenAmounts(walk)).toEqual([]);
      for (const action of await others.locator('footer').getByRole('button').all())
        await within(action, walk);
    };
    await asking();
    await atLargeText(page, asking);
  });
}

const WORST_MERCHANT = 'b_00000000000000000000000000000001';
const UNCONVERTED_MERCHANT = 'b_00000000000000000000000000000002';
const INCOME_MERCHANT = 'b_00000000000000000000000000000003';

const worstMerchant = (id: string): MerchantGroup =>
  id === INCOME_MERCHANT
    ? {
        id,
        name: 'Northwind Industries Holdings Payroll',
        kind: 'BRAND',
        logoUrl: null,
        spent: '0.00',
        received: '98765432.10',
        count: 3,
        lastDate: '2026-11-10',
        baseCurrency: 'EUR',
        paid: '0.00',
        refunded: '0.00',
        paymentCount: 0,
        averagePayment: null,
        firstDate: '2026-09-10',
        firstPaymentDate: null,
        lastPaymentDate: null,
        excluded: {missingBaseAmount: 0},
        variants: [],
      }
    : {
        id,
        name: 'Aleksandra Wiśniewska-Kowalczyk Interior Design and Renovation Studio',
        kind: 'BRAND',
        logoUrl: null,
        spent: '123456789.01',
        received: '0.00',
        count: 3,
        lastDate: '2026-11-10',
        baseCurrency: 'EUR',
        paid: id === WORST_MERCHANT ? '123456789.01' : '0.00',
        refunded: '0.00',
        paymentCount: id === WORST_MERCHANT ? 3 : 0,
        averagePayment: '41152263.00',
        firstDate: '2026-09-10',
        firstPaymentDate: '2026-09-10',
        lastPaymentDate: '2026-11-10',
        excluded: {missingBaseAmount: id === WORST_MERCHANT ? 0 : 1},
        variants: [],
      };

const worstMonthSpent = (index: number) => {
  if (index === 11) return '123456789.01';
  if (index === 10) return '-80.00';
  if (index === 9) return '45.00';
  return '0.00';
};

const worstMerchantMonths = (): MerchantGroupPeriods => ({
  baseCurrency: 'EUR',
  interval: 'month',
  periods: Array.from({length: 12}, (_, index) => {
    const month = new Date(Date.UTC(2025, 11 + index, 1)).toISOString().slice(0, 7);
    return {
      start: `${month}-01`,
      end: `${month}-28`,
      complete: index < 11,
      spent: worstMonthSpent(index),
      received: index === 11 ? '98765432.10' : '0.00',
      count: index >= 9 ? 1 : 0,
    };
  }),
});

const manyTags = (count: number): Row['tags'] =>
  Array.from({length: count}, (_, index) => ({
    id: `00000000-0000-4000-8000-${String(7000 + index).padStart(12, '0')}`,
    name: `Verbouwing-en-onderhoud-woonkamer-2026-${String(index).padStart(2, '0')}`.slice(0, 40),
    color: TAG_COLORS[index % TAG_COLORS.length],
  }));

const worstCase = (): Row[] => [
  row(0, '2026-11-10', {
    note: 'Deposit for the renovation, to be settled against the final invoice in spring',
    tags: manyTags(BANK_TRANSACTION_MAX_TAGS),
    displayDescription: 'Aleksandra Wiśniewska-Kowalczyk Interior Design and Renovation Studio',
    counterpartyName: 'Bartholomew Fitzgerald Northwind Industries Holdings',
    amount: '-12345678.90',
    amountInBaseCurrency: '-12345678.90',
    currency: 'EUR',
    merchantGroupId: WORST_MERCHANT,
    bankName: 'Coöperatieve Rabobank U.A. Zakelijk Betalingsverkeer Amsterdam Zuidoost',
    bankAccountAlias: 'Gezamenlijke rekening huishouden, vaste lasten en vakanties 2026',
    description:
      'SEPA OVERBOEKING IBAN: NL91ABNA0417164300 BIC: ABNANL2A NAAM: ALEKSANDRA WISNIEWSKA-KOWALCZYK INTERIOR DESIGN OMSCHRIJVING: FACTUUR 2026-000123456789/RENOVATIE',
    categoryStatus: 'PENDING',
    categoryWaitingUntil: '2027-10-28',
  }),
  row(1, '2026-11-10', {
    displayDescription: '/TRTP/SEPA-TRANSFER/IBAN/NL91ABNA0417164300/REMI/INV-2026-000123456789',
    amount: '98765432.10',
    amountInBaseCurrency: '98765432.10',
    currency: 'EUR',
    creditDebitIndicator: 'CRDT',
    direction: 'INCOME',
    cashFlowTreatment: 'INCOME',
    category: null,
    categoryStatus: 'PROCESSING',
    merchantGroupId: INCOME_MERCHANT,
    bankAccountId: SAVINGS_ACCOUNT.id,
    bankAccountName: SAVINGS_ACCOUNT.name!,
  }),
  row(2, '2026-11-09', {
    displayDescription: 'Jo',
    amount: '-12345678.90',
    amountInBaseCurrency: '-13234567.89',
    currency: 'CHF',
    category: 'NEEDS_REVIEW',
    merchantGroupId: UNCONVERTED_MERCHANT,
    leftOutOfTotals: true,
  }),
  row(3, '2026-11-09', {
    displayDescription: 'Café 🍕 東京ラーメン',
    tags: manyTags(3),
    amount: '-1234567.89',
    amountInBaseCurrency: '-108642.17',
    currency: 'SEK',
    category: 'HOUSING_AND_UTILITIES',
    categoryStatus: 'SKIPPED',
    categorySource: null,
    bankAccountId: CLOSED_ACCOUNT.id,
    bankAccountName: CLOSED_ACCOUNT.name,
    bankAccountHidden: true,
  }),
];

const worstCaseOthers = (): Row[] => [
  row(10, '2026-10-30', {
    displayDescription: 'Aleksandra Wiśniewska-Kowalczyk Interior Design and Renovation Studio',
    amount: '-12345678.90',
    currency: 'EUR',
    category: 'HOME_IMPROVEMENT',
  }),
  row(11, '2026-10-29', {
    displayDescription: '/TRTP/SEPA-TRANSFER/IBAN/NL91ABNA0417164300/REMI/INV-2026-000123456789',
    amount: '-98765432.10',
    currency: 'CHF',
    category: 'TRANSFER_OUT',
    categorySource: 'HISTORY',
  }),
  row(12, '2026-10-28', {displayDescription: 'Jo', amount: '-1.00', category: null}),
];

const brokenAmounts = (scope: Locator) =>
  scope.evaluate((root) =>
    Array.from(root.querySelectorAll<HTMLElement>('.numeric'))
      .filter((element) => element.offsetParent !== null && element.children.length === 0)
      .filter((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        const lines = new Set(
          Array.from(range.getClientRects()).map((rect) => Math.round(rect.bottom)),
        );
        const text = range.getBoundingClientRect();
        const box = element.parentElement!.getBoundingClientRect();
        return lines.size > 1 || text.left < box.left - 1 || text.right > box.right + 1;
      })
      .map((element) => element.textContent),
  );

test('a merchant’s history that fails to load says so once in History, keeps the payments around it, and loads on Try again', async ({
  page,
}) => {
  await mockLedger(page, worstCase(), {accounts: 'several'});
  let failing = true;
  await page.route(/\/merchants\/b_[0-9a-f]{32}$/, (route) =>
    failing
      ? fulfillJson(route, {statusCode: 429, message: 'Too Many Requests'}, 429)
      : fulfillJson(
          route,
          worstMerchant(new URL(route.request().url()).pathname.split('/').pop()!),
        ),
  );
  let monthsFailed = 0;
  await page.route(/\/merchants\/b_[0-9a-f]{32}\/periods\?/, (route) => {
    if (!failing) return fulfillJson(route, worstMerchantMonths());
    monthsFailed++;
    return fulfillJson(route, {statusCode: 429, message: 'Too Many Requests'}, 429);
  });
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/transactions');
  await listRows(page).first().getByRole('button').click();
  const summary = page.getByTestId('transaction-history');
  await expect(summary.getByRole('alert')).toHaveCount(1);
  expect(monthsFailed).toBeGreaterThan(0);
  await expect(summary.getByRole('alert')).toHaveCount(1);
  await expect(summary.getByText("Couldn't load this merchant's totals")).toHaveCount(1);
  await expect(summary.getByTestId('history-payment').first()).toBeVisible();
  failing = false;
  await summary.getByRole('button', {name: 'Try again'}).click();
  await expect(summary.getByRole('alert')).toHaveCount(0);
  await expect(summary.getByTestId('merchant-months').getByRole('row')).toHaveCount(13);
  await expect(page.getByTestId('merchant-link')).toHaveText(
    'MerchantAleksandra Wiśniewska-Kowalczyk Interior Design and Renovation Studio3 payments · €123,456,789.01 since Sep 2026',
  );
});

test('a merchant’s months that fail to load say so once under its totals, and load on Try again', async ({
  page,
}) => {
  await mockLedger(page, worstCase(), {accounts: 'several'});
  await page.route(/\/merchants\/b_[0-9a-f]{32}$/, (route) =>
    fulfillJson(route, worstMerchant(new URL(route.request().url()).pathname.split('/').pop()!)),
  );
  let failing = true;
  await page.route(/\/merchants\/b_[0-9a-f]{32}\/periods\?/, (route) =>
    failing
      ? fulfillJson(route, {statusCode: 429, message: 'Too Many Requests'}, 429)
      : fulfillJson(route, worstMerchantMonths()),
  );
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/transactions');
  await listRows(page).first().getByRole('button').click();
  const summary = page.getByTestId('transaction-history');
  const alert = summary.getByRole('alert');
  await expect(alert).toHaveCount(1);
  await expect(alert).toContainText("Couldn't load this merchant's months");
  await expect(page.getByTestId('merchant-link')).toContainText(
    '3 payments · €123,456,789.01 since Sep 2026',
  );
  await expect(summary.getByTestId('history-payment').first()).toBeVisible();
  failing = false;
  await alert.getByRole('button', {name: 'Try again'}).click();
  await expect(alert).toHaveCount(0);
  await expect(summary.getByTestId('merchant-months').getByRole('row')).toHaveCount(13);
});

test('a merchant’s first payment says so in History, with no months, and its merchant row counts the one payment', async ({
  page,
}) => {
  await mockLedger(page, worstCase(), {accounts: 'several'});
  await page.route(/\/merchants\/b_[0-9a-f]{32}$/, (route) =>
    fulfillJson(route, {
      ...worstMerchant(new URL(route.request().url()).pathname.split('/').pop()!),
      count: 1,
      paymentCount: 1,
      averagePayment: '123456789.01',
      firstDate: '2026-11-10',
      firstPaymentDate: '2026-11-10',
      lastPaymentDate: '2026-11-10',
    }),
  );
  await page.route(/\/merchants\/b_[0-9a-f]{32}\/periods\?/, (route) =>
    fulfillJson(route, worstMerchantMonths()),
  );
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/transactions');
  await listRows(page).first().getByRole('button').click();
  const inspector = page.getByTestId('bank-transaction-inspector');
  const summary = inspector.getByTestId('transaction-history');
  await expect(
    summary.getByRole('heading', {
      name: 'First payment to Aleksandra Wiśniewska-Kowalczyk Interior Design and Renovation Studio',
    }),
  ).toBeVisible();
  await expect(summary).toContainText('Later ones will show up here.');
  await expect(inspector.getByTestId('merchant-months')).toHaveCount(0);
  await expect(inspector.getByRole('list', {name: 'Payments around this one'})).toHaveCount(0);
  await expect(inspector.getByTestId('merchant-link')).toContainText(
    '1 payment · €123,456,789.01 since Nov 2026',
  );
  await expectNoHorizontalOverflow(page);
});

test('while a merchant’s totals fail to load, its months wait under the one alert and its nearby payments still show', async ({
  page,
}) => {
  await mockLedger(page, worstCase(), {accounts: 'several'});
  await page.route(/\/merchants\/b_[0-9a-f]{32}$/, (route) =>
    fulfillJson(route, {statusCode: 500, message: 'Internal Server Error'}, 500),
  );
  let monthsRead = 0;
  await page.route(/\/merchants\/b_[0-9a-f]{32}\/periods\?/, (route) => {
    monthsRead++;
    return fulfillJson(route, worstMerchantMonths());
  });
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/transactions');
  await listRows(page).first().getByRole('button').click();
  const summary = page.getByTestId('transaction-history');
  await expect(summary.getByRole('alert')).toHaveCount(1);
  expect(monthsRead).toBeGreaterThan(0);
  await expect(summary.getByTestId('merchant-months')).toHaveCount(0);
  await expect(summary.getByRole('status', {name: 'Loading months'})).toHaveCount(0);
  await expect(summary.getByTestId('history-payment').first()).toBeVisible();
});

test('past midnight into a new month, a merchant’s months in History wait for the new month’s figures', async ({
  page,
}) => {
  await mockLedger(page, worstCase(), {accounts: 'several'});
  await page.clock.install({time: new Date('2026-11-30T23:59:30+01:00')});
  await page.route(/\/merchants\/b_[0-9a-f]{32}$/, (route) =>
    fulfillJson(route, worstMerchant(new URL(route.request().url()).pathname.split('/').pop()!)),
  );
  const held: (() => void)[] = [];
  await page.route(/\/merchants\/b_[0-9a-f]{32}\/periods\?/, async (route) => {
    const query = new URL(route.request().url()).searchParams;
    if (query.get('asOf') !== '2026-12-01') return fulfillJson(route, worstMerchantMonths());
    expect(query.get('from')).toBe('2026-01-01');
    await new Promise<void>((resolve) => held.push(resolve));
    const november = worstMerchantMonths();
    await fulfillJson(route, {
      ...november,
      periods: [
        ...november.periods.slice(1).map((period) => ({...period, complete: true})),
        {
          start: '2026-12-01',
          end: '2026-12-31',
          complete: false,
          spent: '45.00',
          received: '0.00',
          count: 1,
        },
      ],
    });
  });
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/transactions');
  await listRows(page).first().getByRole('button').click();
  const summary = page.getByTestId('transaction-history');
  const months = summary.getByTestId('merchant-months');
  await expect(months.getByRole('row')).toHaveCount(13);
  try {
    await page.clock.fastForward(60_000);
    await expect.poll(() => held.length).toBe(1);
    await expect(summary.getByRole('status', {name: 'Loading months'})).toBeVisible();
    await expect(months).toHaveCount(0);
  } finally {
    held.forEach((release) => release());
  }
  await expect(months.getByRole('row').last().locator('th, td')).toHaveText([
    'December 2026 so far',
    '€45.00',
    '1 payment',
  ]);
  await expect(months.getByRole('row').nth(11).locator('th, td')).toHaveText([
    "November 2026, this payment's month",
    '€123,456,789.01',
    '1 payment',
  ]);
});

test.describe('on a touch tablet with a keyboard', () => {
  test.use({viewport: {width: 1024, height: 768}, hasTouch: true});

  test('the category list marks the option Enter picks once its search has focus', async ({
    page,
  }) => {
    await mockLedger(page, worstCase(), {accounts: 'several'});
    await page.route(/\/merchants\/b_[0-9a-f]{32}$/, (route) =>
      fulfillJson(route, worstMerchant(new URL(route.request().url()).pathname.split('/').pop()!)),
    );
    await page.route(/\/merchants\/b_[0-9a-f]{32}\/periods\?/, (route) =>
      fulfillJson(route, worstMerchantMonths()),
    );
    await page.goto('/transactions');
    await listRows(page).nth(2).getByRole('button').click();
    await page.getByRole('combobox', {name: 'Transaction category'}).click();
    const search = page.getByPlaceholder('Search categories…');
    await expect(search).not.toBeFocused();
    const marked = page.locator('[cmdk-item][data-selected=true]');
    await expect.poll(() => rowTint(marked)).toBe('none');
    await search.focus();
    await expect(marked).toHaveCSS('outline-style', 'none');
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => rowTint(marked)).toBe('hover');
    await expect(marked).toHaveCSS('outline-style', 'solid');
  });
});

test('on a phone, a six-figure uncategorized count fits whole on the line under the header at 320px', async ({
  page,
}) => {
  await mockLedger(page, history());
  await page.route('**/bank-transactions/review-counts', (route) =>
    fulfillJson(route, {...EMPTY_REVIEW_COUNTS, uncategorized: 128400}),
  );
  await page.setViewportSize({width: 320, height: 700});
  await page.goto('/transactions');
  const count = page.getByRole('button', {name: '128,400 uncategorized'});
  await expect(count).toBeVisible();
  const [countBox, bar] = await Promise.all([
    boxOf(count),
    boxOf(page.getByTestId('transactions-toolbar')),
  ]);
  expect(countBox.y).toBeGreaterThanOrEqual(bar.y + bar.height);
  expect(await count.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await expectNoHorizontalOverflow(page);
});

for (const width of [320, 1440]) {
  test(`fits the waiting note and keeps a row’s Waiting label at 150% text at ${width}px`, async ({
    page,
  }) => {
    const rows = worstCase();
    rows[3] = {
      ...rows[3],
      amount: '-12.50',
      amountInBaseCurrency: '-1.10',
      bankAccountHidden: false,
      categoryStatus: 'PENDING',
      categoryWaitingUntil: '2027-10-28',
    };
    await mockLedger(page, rows, {accounts: 'several'});
    await mockJson(page, '**/bank-transactions/review-counts', {
      ...EMPTY_REVIEW_COUNTS,
      waiting: 52840,
      waitingUntil: '2027-10-28',
    });
    await page.setViewportSize({width, height: 900});
    await page.goto('/transactions');
    await expect(listRows(page)).toHaveCount(4);
    await page.addStyleTag({content: 'html { font-size: 150%; }'});
    await animationsSettled(page.locator('body'));
    const note = page.getByTestId('waiting-note');
    await expect(note.getByRole('heading')).toHaveText(
      '52,840 transactions are over the AI limit and will be categorized from 28 Oct 2027.',
    );
    await expect(note).toContainText('You can choose their categories yourself now. AI allowance');
    const line = listRows(page)
      .nth(3)
      .locator(
        '[data-testid="ledger-row-meta"]:visible, [data-testid="ledger-row-category"]:visible',
      );
    await expect(line).toContainText('Housing and utilities · Waiting');
    const shownLine = line.locator('xpath=ancestor-or-self::*[contains(@class, "truncate")][1]');
    const [lineBox, row, main, noteBox] = await Promise.all([
      boxOf(shownLine),
      boxOf(listRows(page).nth(3)),
      boxOf(page.locator('main')),
      boxOf(note),
    ]);
    expect(lineBox.x + lineBox.width, 'the line inside its row').toBeLessThanOrEqual(
      row.x + row.width + 1,
    );
    expect(
      await line.evaluate((element) =>
        [element, element.parentElement!].some(
          (box) => getComputedStyle(box).textOverflow === 'ellipsis',
        ),
      ),
      'a long line ends in an ellipsis',
    ).toBe(true);
    expect(noteBox.x + noteBox.width).toBeLessThanOrEqual(main.x + main.width + 1);
    expect(await note.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    const allowance = note.getByRole('link', {name: 'AI allowance'});
    const [close, show, linkLines] = await Promise.all([
      boxOf(note.getByRole('button', {name: 'Close'})),
      boxOf(note.getByRole('button', {name: 'Show'})),
      allowance.evaluate((element) => {
        const lineHeight = parseFloat(getComputedStyle(element.parentElement!).lineHeight);
        return [...element.getClientRects()].map((line) => line.height - lineHeight);
      }),
    ]);
    for (const over of linkLines)
      expect(over, 'The link keeps its sentence’s line height').toBeLessThanOrEqual(1);
    expect(close.x + close.width, 'Close at the right end').toBeGreaterThanOrEqual(
      noteBox.x + noteBox.width - 24,
    );
    expect(
      Math.abs(close.y + close.height / 2 - (show.y + show.height / 2)),
      'Close beside Show',
    ).toBeLessThanOrEqual(1);
    await expect(note, 'The note is a filled card').not.toHaveCSS(
      'background-color',
      'rgba(0, 0, 0, 0)',
    );
    if (width === 1440) await expectNoHorizontalOverflow(page);
  });
}

test('keeps rows, tiles and the Category column in place beside the rail with worst-case values', async ({
  page,
}) => {
  await page.setViewportSize({width: 1440, height: 900});
  const lefts: number[] = [];
  for (const accounts of ['one', 'several'] as const) {
    // Playwright: later routes win.
    await mockLedger(page, worstCase(), {accounts});
    await page.goto('/transactions');
    await expect(listRows(page)).toHaveCount(4);
    const account = (index: number) => listRows(page).nth(index).getByTestId('ledger-row-account');
    if (accounts === 'several') {
      await expect(account(1)).toHaveText(SAVINGS_ACCOUNT.name!);
      await expect(account(2)).toHaveText(CURRENT_ACCOUNT.name!);
      await expect(account(3)).toHaveText(CLOSED_ACCOUNT.name);
    } else await expect(account(1)).toHaveCount(0);
    lefts.push(
      Math.round((await boxOf(listRows(page).first().getByTestId('ledger-row-category'))).x),
    );
    for (const [testId, edge] of [
      ['ledger-row-category', 'left'],
      ['ledger-row-amount', 'right'],
    ] as const) {
      const xs = await Promise.all(
        (await listRows(page).all()).map(async (row) => {
          const box = await boxOf(row.getByTestId(testId));
          return Math.round(edge === 'left' ? box.x : box.x + box.width);
        }),
      );
      expect(new Set(xs).size, `${testId} column with ${accounts} accounts`).toBe(1);
    }
    for (const row of await listRows(page).all()) {
      const [name, amount] = await Promise.all([
        boxOf(row.getByTestId('ledger-row-category')),
        boxOf(row.getByTestId('ledger-row-amount')),
      ]);
      expect(name.x + name.width).toBeLessThanOrEqual(amount.x);
    }
    await expectNoHorizontalOverflow(page);
  }
  expect(lefts[1], 'Category column').toBe(lefts[0]);
});

for (const theme of ['light', 'dark'] as const) {
  for (const width of [1440, 390, 320]) {
    test(`fits the worst-case list, day totals, summary line and details at ${width}px in ${theme}`, async ({
      page,
    }) => {
      test.slow();
      await storeTheme(page, theme);
      const rows = [
        ...worstCase(),
        ...Array.from({length: 30}, (_, index) => row(20 + index, '2026-11-09')),
      ];
      await mockLedger(page, rows, {accounts: 'several', bulkOthers: worstCaseOthers()});
      await mockJson(page, '**/bank-transactions/review-counts', {
        ...EMPTY_REVIEW_COUNTS,
        needsReview: 1,
        uncategorized: 1,
        waiting: 52840,
        waitingUntil: '2027-10-28',
      });
      let releaseMonths = () => {};
      const monthsHeld =
        width === 1440 ? new Promise<void>((resolve) => (releaseMonths = resolve)) : undefined;
      await page.route(/\/merchants\/b_[0-9a-f]{32}\/periods\?/, async (route) => {
        await monthsHeld;
        await fulfillJson(route, worstMerchantMonths());
      });
      await page.route(/\/merchants\/b_[0-9a-f]{32}$/, (route) =>
        fulfillJson(
          route,
          worstMerchant(new URL(route.request().url()).pathname.split('/').pop()!),
        ),
      );
      await page.route(`**/bank-transactions/${rows[0].id}/recurring?**`, (route) =>
        fulfillJson(route, {
          key: 'a9'.repeat(16),
          cadence: 'FOUR_WEEKLY',
          status: 'ACTIVE',
          nextExpectedDate: '2026-12-08',
          payments: [],
        } satisfies BankTransactionRecurring),
      );
      let releaseList!: () => void;
      const listHeld = new Promise<void>((resolve) => (releaseList = resolve));
      await page.route('**/bank-transactions?**', async (route) => {
        await listHeld;
        await route.fallback();
      });
      try {
        const leftOutHeights: number[] = [];
        let outflowBar = '';
        await page.setViewportSize({width, height: 900});
        await page.goto('/transactions');
        await expectTheme(page, theme);
        const placeholders = page.locator('main [aria-busy="true"] [data-bone-row]');
        await expect(placeholders.first()).toBeVisible();
        await expect(page.getByRole('heading', {name: 'No transactions yet'})).toHaveCount(0);
        const boneHeight = Math.round((await boxOf(placeholders.first())).height);
        releaseList();
        await expect(listRows(page)).toHaveCount(34);
        await expect(ledger(page).getByTestId('ledger-day-total')).toHaveCount(2);
        expect(
          Math.round(
            (await boxOf(listRows(page).nth(5).locator('[data-transaction-row]').first())).height,
          ),
          `${width}px placeholder rows keep the height of the rows they stand for`,
        ).toBe(boneHeight);
        rows.length = 4;
        await page.goto('/transactions');
        await expect(listRows(page)).toHaveCount(4);
        await expect(page.getByTestId('waiting-note').getByRole('heading')).toHaveText(
          '52,840 transactions are over the AI limit and will be categorized from 28 Oct 2027.',
        );
        await expect(ledger(page).getByTestId('ledger-day-total')).toHaveText([
          'Day total +€86,419,753.20',
          'Day total -€13,343,210.06',
        ]);
        if (width === 1440)
          await expect.poll(() => textOf(summaryLine(page))).toContain('Spending €25,688,888.96');
        const lines = listRows(page).locator(
          '[data-testid="ledger-row-meta"]:visible, [data-testid="ledger-row-category"]:visible',
        );
        await expect(lines).toHaveText([
          /Groceries · Waiting/,
          /Categorizing…/,
          /Uncategorized|Left out/,
          /Hidden account/,
        ]);
        const rowsFit = await listRows(page).evaluateAll((items) =>
          items.map((item) => {
            const box = item.getBoundingClientRect();
            const amount = item.querySelector('[data-testid="ledger-row-amount"]')!;
            const amountBox = amount.getBoundingClientRect();
            const texts = [
              ...item.querySelectorAll<HTMLElement>('[data-transaction-row] span'),
            ].filter(
              (span) =>
                span.textContent &&
                !span.classList.contains('sr-only') &&
                !['inline', 'contents'].includes(getComputedStyle(span).display) &&
                span.getBoundingClientRect().width > 0,
            );
            return {
              amountWhole:
                amount.scrollWidth <= amount.clientWidth + 1 && amountBox.right <= box.right + 1,
              textInside: texts.every((span) => {
                const textBox = span.getBoundingClientRect();
                return textBox.right <= box.right + 1 && textBox.left >= box.left - 1;
              }),
              touchHigh: box.height >= 44,
            };
          }),
        );
        expect(rowsFit, `${width}px`).toEqual(
          Array(4).fill({amountWhole: true, textInside: true, touchHigh: true}),
        );
        await expect(listRows(page).first()).toContainText('-€12,345,678.90');
        await expect(listRows(page).nth(2)).toContainText('-CHF 12,345,678.90');
        expect(await brokenAmounts(page.locator('main'))).toEqual([]);
        await expectNoHorizontalOverflow(page);

        for (const [index, figure] of [
          [0, '-€12,345,678.90'],
          [1, '+€98,765,432.10'],
          [2, '-CHF 12,345,678.90'],
          [3, '-SEK 1,234,567.89'],
        ] as const) {
          await listRows(page).nth(index).getByRole('button').click();
          const inspector = page.getByTestId('bank-transaction-inspector');
          const amount = inspector.getByTestId('bank-transaction-detail-amount');
          await expect(amount).toHaveText(figure);
          await animationsSettled(inspector);
          const [panel, heading] = await Promise.all([
            boxOf(inspector),
            boxOf(inspector.getByRole('heading', {level: 2}).first()),
          ]);
          expect(heading.x + heading.width).toBeLessThanOrEqual(panel.x + panel.width + 1);
          expect(await brokenAmounts(amount), `${figure} at ${width}px`).toEqual([]);
          expect((await boxOf(amount)).y, `${figure} leads at ${width}px`).toBeLessThan(heading.y);
          const lineHeight = await inspector
            .getByRole('heading', {level: 2})
            .first()
            .evaluate((element) => parseFloat(getComputedStyle(element).lineHeight));
          expect(heading.height).toBeLessThanOrEqual(lineHeight * 2 + 1);
          const field = inspector.getByRole('combobox', {name: 'Transaction category'});
          const [edge, warning] = await field.evaluate((element) => {
            const probe = document.createElement('span');
            probe.className = 'text-warning';
            element.append(probe);
            const colour = getComputedStyle(probe).color;
            probe.remove();
            const style = getComputedStyle(element);
            return [style.borderTopColor, colour];
          });
          if (index === 2) {
            expect(edge, `uncategorized outline at ${width}px`).toBe(warning);
            await expect(inspector.getByTestId('bank-transaction-category-status')).toHaveText(
              'Uncategorized',
            );
            const control = inspector.getByTestId('bank-transaction-category-control');
            const account = inspector.getByTestId('transaction-account');
            expect((await boxOf(control)).height).toBe((await boxOf(account)).height);
          } else expect(edge, `${figure} field edge at ${width}px`).not.toBe(warning);
          const clear = 'rgba(0, 0, 0, 0)';
          await page.mouse.move(0, 0);
          await expect(field, `${figure} category fill at ${width}px`).toHaveCSS(
            'background-color',
            clear,
          );
          const quiet = [
            field,
            inspector.getByRole('textbox', {name: 'Note'}),
            inspector.getByRole('button', {name: 'Add tag'}),
          ];
          if (index === 1) {
            for (const control of quiet) {
              await expect(control).toHaveCSS('background-color', clear);
              if (width < 1440) continue;
              await control.hover();
              await expect(control).not.toHaveCSS('background-color', clear);
              await page.mouse.move(0, 0);
              await expect(control).toHaveCSS('background-color', clear);
              await page.keyboard.press('Tab');
              await control.focus();
              await expect(control).not.toHaveCSS('background-color', clear);
            }
          }
          const summary = inspector.getByTestId('transaction-history');
          const merchantLink = inspector.getByTestId('merchant-link');
          const seriesLink = inspector.getByTestId('recurring-series');
          if (index === 0) {
            await expect(merchantLink).toContainText('3 payments · €123,456,789.01 since Sep 2026');
            await expect(seriesLink).toContainText('Every 4 weeksNext expected 8 Dec 2026');
            const months = summary.getByTestId('merchant-months');
            const loading = summary.getByRole('status', {name: 'Loading months'});
            if (width === 1440) {
              const kept = (await boxOf(loading)).height;
              releaseMonths();
              await expect(months).toBeVisible();
              expect((await boxOf(panelChart(months))).height).toBe(kept);
            }
            await expect(chartBars(months)).toHaveCount(3);
            await expect(months.locator('.recharts-xAxis-tick-labels text')).toHaveText([
              'Dec 2025',
              'Nov 2026 so far',
            ]);
            await expectAxisLabelsInside(months);
            const cells = (row: number) => months.getByRole('row').nth(row).locator('th, td');
            await expect(months.getByRole('row')).toHaveCount(13);
            await expect(cells(12)).toHaveText([
              "November 2026 so far, this payment's month",
              '€123,456,789.01',
              '1 payment',
            ]);
            const bars = await chartBars(months).evaluateAll((paths) =>
              paths.map((bar) => [
                getComputedStyle(bar).fill,
                bar.getAttribute('fill-opacity'),
                [null, 'none'].includes(bar.getAttribute('stroke'))
                  ? null
                  : bar.getAttribute('stroke-opacity'),
              ]),
            );
            const [primary, chartIn] = await Promise.all([
              themeColour(page, 'chart-primary'),
              themeColour(page, 'chart-in'),
            ]);
            expect(bars).toEqual([
              [primary, '0.7', null],
              [primary, '1', null],
              [chartIn, '0.14', '0.7'],
            ]);
            await expect(cells(11)).toHaveText(['October 2026', '+€80.00 back', '1 payment']);
            outflowBar = primary;
            const readout = summary.getByTestId('chart-readout');
            await wheelIntoView(page, panelChart(months));
            const chartTop = (await boxOf(panelChart(months))).y;
            const [sliver, back, plot] = await Promise.all([
              boxOf(chartBars(months).first()),
              boxOf(chartBars(months).last()),
              boxOf(panelChart(months)),
            ]);
            await page.mouse.move(sliver.x + sliver.width / 2, plot.y + plot.height / 2);
            await expect(readout).toHaveText('Sep 2026 · €45.00 · 1 payment');
            await page.mouse.move(back.x + back.width / 2, plot.y + plot.height / 2);
            await expect(readout).toHaveText('Oct 2026 · +€80.00 back · 1 payment');
            await expect(amount).toHaveText(figure);
            expect((await boxOf(panelChart(months))).y).toBe(chartTop);
            await inspector.getByRole('heading', {level: 2}).first().hover();
            await expect(readout).toHaveText('');
            await atLargeText(page, async () => {
              await wheelIntoView(page, panelChart(months));
              const [panelBox, plotBox] = await Promise.all([
                boxOf(inspector),
                boxOf(panelChart(months)),
              ]);
              await page.mouse.move(plotBox.x + plotBox.width - 8, plotBox.y + plotBox.height / 2);
              await expect(readout).toContainText('Nov 2026 so far');
              for (const part of [merchantLink, seriesLink, readout, summary])
                expect((await boxOf(part)).x + (await boxOf(part)).width).toBeLessThanOrEqual(
                  panelBox.x + panelBox.width + 1,
                );
              expect(await brokenAmounts(summary)).toEqual([]);
              for (const link of [merchantLink, seriesLink]) {
                expect(
                  await link.evaluate((element) => element.scrollWidth <= element.clientWidth),
                ).toBe(true);
                expect(
                  await link
                    .getByTestId('nav-row-detail')
                    .evaluate((detail) => detail.scrollWidth <= detail.clientWidth),
                ).toBe(true);
              }
              await inspector.getByRole('heading', {level: 2}).first().hover();
            });
          } else if (index === 1) {
            await expect(merchantLink).toContainText('3 payments · +€98,765,432.10 since Sep 2026');
            await expect(summary.getByRole('table', {name: 'Received per month'})).toHaveCount(1);
            const incomeFill = await themeColour(page, 'chart-in');
            await expect
              .poll(() => barFills(summary.getByTestId('merchant-months')))
              .toEqual([incomeFill]);
            expect(outflowBar).not.toBe(await themeColour(page, 'chart-in'));
          } else if (index === 2) {
            await expect(merchantLink).toContainText('3 payments since Sep 2026');
            const months = summary.getByTestId('merchant-months');
            await expect(months.getByRole('table', {name: 'Payments per month'})).toHaveCount(1);
            await expect(months.getByRole('row').nth(11).locator('th, td')).toHaveText([
              'October 2026',
              '1 payment',
            ]);
            const heights = await chartBars(months).evaluateAll((bars) =>
              bars.map((bar) => bar.getBoundingClientRect().height),
            );
            expect(heights).toHaveLength(3);
            expect(heights[1]).toBeGreaterThan(0);
            expect(heights[1]).toBe(heights[2]);
          } else {
            await expect(summary).toHaveCount(0);
            await expect(
              inspector.getByRole('heading', {name: 'History', exact: true}),
            ).toBeHidden();
            const status = inspector.getByTestId('bank-transaction-category-status');
            await expect(status).toHaveText('AI categorization is off. Choose a category.');
            const statusBox = await boxOf(status);
            expect(
              statusBox.x + statusBox.width,
              `category status at ${width}px`,
            ).toBeLessThanOrEqual(panel.x + panel.width + 1);
          }
          if (index === 1) {
            await expect(field).toContainText('Uncategorized');
            await expect(field.locator('svg:visible')).toHaveCount(2);
            expect((await boxOf(field)).height, `category field at ${width}px`).toBe(
              width < 640 ? 44 : 32,
            );
          }
          if (index !== 3) {
            await wheelIntoView(page, summary);
            const [group, link] = await Promise.all([boxOf(summary), boxOf(merchantLink)]);
            for (const box of [group, link])
              expect(box.x + box.width, `history at ${width}px`).toBeLessThanOrEqual(
                panel.x + panel.width + 1,
              );
          }
          const disclosure = inspector.getByRole('button', {name: 'Bank details', exact: true});
          await wheelIntoView(page, disclosure);
          await disclosure.click();
          await expect(disclosure).toHaveAttribute('aria-expanded', 'true');
          const spill = await inspector.evaluate((root) => {
            const edge = root.getBoundingClientRect().right;
            return [...root.querySelectorAll('*')]
              .filter((node) => !node.closest('.sr-only'))
              .filter((node) => node.getBoundingClientRect().right > edge + 1)
              .map((node) => node.textContent?.slice(0, 40));
          });
          expect(spill, `${figure} at ${width}px`).toEqual([]);
          if (index === 0) {
            const scrolled = inspector.getByTestId('bank-transaction-inspector-body');
            await scrolled.locator('[data-radix-scroll-area-viewport]').hover();
            await page.mouse.wheel(0, 2000);
            await expect
              .poll(() =>
                scrolled
                  .locator('[data-radix-scroll-area-viewport]')
                  .evaluate((element) => element.scrollTop),
              )
              .toBeGreaterThan(80);
            const close = inspector.getByRole('button', {name: 'Close transaction details'});
            const [closeBox, body] = await Promise.all([boxOf(close), boxOf(scrolled)]);
            if (width >= 1024) {
              expect(closeBox.y - panel.y, `${width}px pinned Close`).toBeLessThanOrEqual(16);
              await expect(close).toHaveCSS(
                'background-color',
                await inspector.evaluate((element) => {
                  let painted: Element | null = element;
                  while (
                    painted &&
                    getComputedStyle(painted).backgroundColor === 'rgba(0, 0, 0, 0)'
                  )
                    painted = painted.parentElement;
                  return getComputedStyle(painted ?? document.body).backgroundColor;
                }),
              );
              expect(
                await close.evaluate((element) =>
                  parseFloat(getComputedStyle(element).borderRadius),
                ),
              ).toBeLessThan(closeBox.width / 4);
            } else
              expect(closeBox.y + closeBox.height, `${width}px Close scrolled away`).toBeLessThan(
                body.y,
              );
          }
          if (index === 0) {
            const accountRow = inspector.getByTestId('transaction-account');
            await expect(accountRow.getByRole('term')).toHaveText('Paid from');
            for (const text of [
              'Gezamenlijke rekening huishouden, vaste lasten en vakanties 2026',
              '· Coöperatieve Rabobank U.A. Zakelijk Betalingsverkeer Amsterdam Zuidoost',
            ]) {
              const line = accountRow.getByText(text, {exact: true});
              expect(
                await line.evaluate((element) => element.scrollWidth > element.clientWidth),
                `${text} cut short at ${width}px`,
              ).toBe(true);
              expect((await boxOf(line)).height, `${text} on one line`).toBeLessThan(24);
            }
          }
          if (index === 0) {
            const full = inspector.getByTestId('bank-details-fold').locator('dd', {
              hasText: 'Gezamenlijke rekening huishouden, vaste lasten en vakanties 2026',
            });
            await expect(full).toBeVisible();
            expect(
              await full.evaluate((element) => element.scrollWidth <= element.clientWidth),
            ).toBe(true);
          }
          const leftOut = inspector.getByTestId('left-out-setting');
          await expect(leftOut).toHaveText('Leave out of totals');
          leftOutHeights.push((await boxOf(leftOut)).height);
          await expectNoHorizontalOverflow(page);
          if (index === 0) {
            const dotLinedUp = async () => {
              await animationsSettled(inspector);
              const value = inspector.getByTestId('transaction-account').getByRole('definition');
              const tag = inspector.getByTestId('transaction-tags').getByRole('listitem').first();
              const dot = await boxOf(tag.locator('[aria-hidden]').first());
              const {x} = await boxOf(value);
              expect(Math.abs(dot.x - x), `tag at ${width}px`).toBeLessThan(1);
              const icon = await boxOf(field.locator('svg').first());
              expect(Math.abs(icon.x - x), `category icon at ${width}px`).toBeLessThan(1);
              expect(
                await inspector.evaluate((element) => element.scrollWidth <= element.clientWidth),
              ).toBe(true);
            };
            await dotLinedUp();
            await atLargeText(page, dotLinedUp);
          }
          if (index === 2) {
            const account = inspector.getByTestId('transaction-account');
            const linedUp = async () => {
              await animationsSettled(inspector);
              const value = (await boxOf(account.getByRole('definition'))).x;
              const note = inspector.getByRole('textbox', {name: 'Note'});
              const plus = inspector.getByRole('button', {name: 'Add tag'}).locator('svg path');
              for (const [what, x] of [
                ['category', (await boxOf(field.getByText('Choose a category'))).x],
                ['note', await fieldTextStart(note)],
                ['Add tag', (await boxOf(plus.first())).x],
              ] as const)
                expect(Math.abs(x - value), `${what} text at ${width}px`).toBeLessThan(1);
            };
            await linedUp();
            await atLargeText(page, linedUp);
          }
          await page.keyboard.press('Escape');
          await expect(page).not.toHaveURL(/transactionId/);
        }

        expect(new Set(leftOutHeights.map(Math.round)).size, `${width}px left-out rows`).toBe(1);

        const firstRow = listRows(page).first();
        const bar = page.getByRole('toolbar', {name: 'Selected transactions'});
        const summary = page.getByTestId('selection-summary').filter({visible: true});
        if (width < 1440) {
          await page.getByRole('button', {name: 'More', exact: true}).click();
          await page
            .getByRole('dialog', {name: 'Transactions'})
            .getByRole('button', {name: 'Select', exact: true})
            .click();
          await expect(summary).toHaveText('Select transactions');
          const [box, tile] = await Promise.all([
            boxOf(firstRow.getByRole('checkbox')),
            boxOf(firstRow.getByTestId(/^(merchant-logo-tile|ledger-row-mark)$/).first()),
          ]);
          expect(Math.round(tile.x), `tile at ${width}px`).toBe(
            Math.round((await boxOf(firstRow)).x),
          );
          expect(
            Math.abs(box.x + box.width / 2 - tile.x - tile.width / 2),
            `box on its tile at ${width}px`,
          ).toBeLessThan(1);
          await page.getByRole('button', {name: 'Select all', exact: true}).click();
        } else {
          await firstRow.hover();
          await firstRow.getByRole('checkbox').click();
          await bar.getByRole('button', {name: 'Select all 4'}).click();
        }
        await expect(summary).toHaveText('4 selected · €86,419,753.20');
        await animationsSettled(bar);
        const [barBox, mainBox] = await Promise.all([boxOf(bar), boxOf(page.locator('main'))]);
        expect(barBox.x, `dock at ${width}px`).toBeGreaterThanOrEqual(mainBox.x);
        expect(barBox.x + barBox.width).toBeLessThanOrEqual(mainBox.x + mainBox.width + 1);
        const [barColor, pageColor] = await Promise.all([
          bar.evaluate((element) => getComputedStyle(element).backgroundColor),
          page
            .locator('[data-app-shell]')
            .evaluate((element) => getComputedStyle(element).backgroundColor),
        ]);
        expect(barColor, `dock colour in ${theme}`).toBe(pageColor);
        const fits = await bar.evaluate((element) => {
          const box = element.getBoundingClientRect();
          return [...element.querySelectorAll('button')]
            .map((button) => button.getBoundingClientRect())
            .every((button) => button.left >= box.left && button.right <= box.right);
        });
        expect(fits, `dock controls at ${width}px`).toBe(true);
        if (width < 1440) {
          expect(Math.round(barBox.width), `dock spans the screen at ${width}px`).toBe(width);
          const [done, count] = await Promise.all([
            boxOf(page.getByRole('button', {name: 'Done'})),
            boxOf(summary),
          ]);
          expect(done.x + done.width, `Done at ${width}px`).toBeLessThanOrEqual(width);
          expect(count.height, `count on one line at ${width}px`).toBeLessThan(28);
        }
        await expectNoHorizontalOverflow(page);
        await bar.getByRole('button', {name: 'Category'}).click();
        if (width >= 1440) {
          const search = page.getByPlaceholder('Search categories…');
          const list = page
            .getByTestId('category-command-scroll')
            .locator('[data-radix-scroll-area-viewport]');
          await animationsSettled(page.locator('[data-radix-popper-content-wrapper]'));
          const [searchBefore, listBox] = await Promise.all([boxOf(search), boxOf(list)]);
          expect(await searchLine(search)).toEqual(SEARCH_LINE);
          expect(listBox.height).toBeLessThanOrEqual(288);
          await list.hover();
          await page.mouse.wheel(0, 2000);
          await expect.poll(() => list.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
          expect((await boxOf(search)).y).toBe(searchBefore.y);
          await search.fill('hous');
          await expect(page.getByRole('option')).toHaveText(['Housing and utilities']);
        }
        if (width < 1440) {
          const sheet = page.getByTestId('bulk-category-sheet');
          const search = sheet.getByRole('searchbox', {name: 'Search categories'});
          await expect(search).not.toBeFocused();
          expect(await searchLine(search)).toEqual({...SEARCH_LINE, outline: expect.any(String)});
          await search.fill('hous');
          await expect(sheet.getByRole('listitem')).toHaveText(['Housing and utilities']);
          await search.fill('no such category');
          await expect(sheet.getByRole('status')).toHaveText('No categories found.');
          await search.fill('hous');
        }
        await (
          width < 1440
            ? page
                .getByTestId('bulk-category-sheet')
                .getByRole('button', {name: 'Housing and utilities'})
            : page.getByRole('option', {name: 'Housing and utilities'})
        ).click();
        const step = page.getByTestId('bulk-category-step');
        await expect(step.getByRole('heading')).toHaveText('Change 4 to Housing and utilities?');
        await animationsSettled(step);
        const stepBox = await boxOf(step);
        for (const button of await step.getByRole('button').all()) {
          const box = await boxOf(button);
          expect(box.x + box.width, `step button at ${width}px`).toBeLessThanOrEqual(
            stepBox.x + stepBox.width + 1,
          );
        }
        if (width >= 1440) {
          const popup = page.getByRole('dialog', {name: 'Change category'});
          await expect(popup).toContainText('Change 4 to Housing and utilities?');
          const [popupBox, category] = await Promise.all([
            boxOf(popup),
            boxOf(bar.getByRole('button', {name: 'Category'})),
          ]);
          expect(popupBox.y, 'pop-up inside the window').toBeGreaterThanOrEqual(0);
          expect(popupBox.y + popupBox.height, 'pop-up over Category').toBeLessThanOrEqual(
            category.y,
          );
        }
        await expect(step.getByRole('button', {name: 'Change all 7'})).toBeVisible();
        await expect(step).toContainText('AI re-checks');
        expect(await brokenAmounts(step), `step amounts at ${width}px`).toEqual([]);
        await expectNoHorizontalOverflow(page);
        await step.getByRole('button', {name: 'Cancel'}).click();
        await expect(step).toBeHidden();
        if (width === 390 && theme === 'light') {
          const sheet = page.getByTestId('bulk-category-sheet');
          const search = sheet.getByRole('searchbox', {name: 'Search categories'});
          await bar.getByRole('button', {name: 'Category'}).click();
          await expect(search).toHaveValue('');
          await search.fill('hous');
          await sheet.getByRole('button', {name: 'Housing and utilities'}).focus();
          await page.keyboard.press('Escape');
          await expect(sheet).toBeHidden();
          await bar.getByRole('button', {name: 'Category'}).click();
          await expect(search).toHaveValue('');
          await page.keyboard.press('Escape');
          await expect(sheet).toBeHidden();
        }
        await (
          width < 1440
            ? page.getByRole('button', {name: 'Done'})
            : bar.getByRole('button', {name: 'Clear the selection'})
        ).click();
        await expect(bar).toBeHidden();
      } finally {
        releaseMonths();
        releaseList();
      }
    });
  }
}

async function everyFilterInForce(page: Page) {
  await mockLedger(
    page,
    history().map((candidate, index) => ({
      ...candidate,
      ...(index < 6
        ? {category: null, categoryStatus: 'FAILED' as const}
        : {category: 'HOUSING_AND_UTILITIES' as const}),
    })),
    {accounts: 'several'},
  );
  const search = new URLSearchParams({
    date: JSON.stringify({from: '2025-01-03', to: '2026-10-28'}),
    bankAccountIds: JSON.stringify([CURRENT_ACCOUNT.id, SAVINGS_ACCOUNT.id]),
    categories: JSON.stringify(['HOUSING_AND_UTILITIES', 'TAXES_AND_GOVERNMENT']),
    cashFlows: JSON.stringify(['SPENDING', 'INCOME']),
    categorySources: JSON.stringify(['AI', 'MANUAL']),
    baseAmount: 'PRESENT',
    categoryStatuses: JSON.stringify(['FAILED', 'CATEGORIZING']),
    recurringSeriesKey: '0123456789abcdef0123456789abcdef',
    merchantGroup: 'b_0123456789abcdef0123456789abcdef',
    incomeSource: 'Bartholomew Fitzgerald Northwind Industries Holdings',
    search: 'Aleksandra Wiśniewska-Kowalczyk Interior Design',
  });
  const chipList = page.getByTestId('bank-transaction-filter-chips');
  const chips = chipList.locator('[data-filter-chip]');
  const toolbar = page.getByTestId('transactions-toolbar');
  const october = listRows(page).filter({hasText: '1 Oct 2026'}).first();
  return {search, chipList, chips, toolbar, october};
}

const contentBox = (page: Page) =>
  pageScroller(page).evaluate((card) => {
    const top = card.getBoundingClientRect().top + card.clientTop;
    return {top, bottom: top + card.clientHeight};
  });

async function startPicking(page: Page, index: number) {
  await page.getByRole('button', {name: 'More', exact: true}).click();
  await page
    .getByRole('dialog', {name: 'Transactions'})
    .getByRole('button', {name: 'Select'})
    .click();
  await listRows(page).nth(index).getByRole('button').first().click();
  await expect(listRows(page).nth(index).getByRole('checkbox')).toBeChecked();
}

const childrenInside = (element: Element) => {
  const box = element.getBoundingClientRect();
  return [...element.children].every((child) => {
    const inner = child.getBoundingClientRect();
    return inner.left >= box.left - 0.5 && inner.right <= box.right + 0.5;
  });
};

const coversRows = (bar: Locator) =>
  bar.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height - 2);
    return !!hit && element.contains(hit);
  });

const scrollPage = (page: Page, by: number) =>
  pageScroller(page).evaluate((scroller, distance) => scroller.scrollBy(0, distance), by);

/** Browsers: media queries in rem follow the default font size, which only the browser settings change. */
async function useDefaultFontSize(page: Page, px: number) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Page.setFontSizes', {fontSizes: {standard: px}});
}

test('when the totals fail to load, the list shows and the totals beside it stay blank', async ({
  page,
}) => {
  const {search} = await everyFilterInForce(page);
  let failed = 0;
  await page.route('**/bank-transactions/totals?**', (route) => {
    failed += 1;
    return route.fulfill({status: 500});
  });
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto(`/transactions?${search}`);
  await expect(listRows(page).first()).toBeVisible();
  await expect.poll(() => failed).toBeGreaterThan(0);
  const totals = summaryLine(page);
  await expect(totals).toBeVisible();
  await expect(totals).not.toContainText('€');
  await expect(page.getByTestId('bank-transactions-summary-strip')).toHaveCount(0);
  await expect(listRows(page).first()).toBeVisible();
});

test('with a larger default font, the search line stays in reach over the scrolled list and beside an open transaction', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'The default font size is set through Chromium CDP.');
  const {search, chips, toolbar, october} = await everyFilterInForce(page);
  await useDefaultFontSize(page, 24);
  await page.setViewportSize({width: 1200, height: 900});
  await page.goto(`/transactions?${search}`);
  await expect(chips).toHaveCount(9);
  await scrollPage(page, (await boxOf(october)).y + 200);
  const bar = await boxOf(toolbar);
  expect(bar.y).toBeGreaterThanOrEqual(0);
  expect(await coversRows(toolbar)).toBe(true);
  await toolbar.getByRole('button', {name: /^Filters/}).click();
  await expect(filtersLayer(page)).toBeVisible();
  await page.keyboard.press('Escape');

  await listRows(page).first().getByRole('button').first().click();
  const details = page.getByTestId('bank-transaction-inspector');
  await expect(details).toBeVisible();
  await animationsSettled(details);
  const filters = await boxOf(toolbar.getByRole('button', {name: /^Filters/}));
  const sideLeft = await details.evaluate((element) => element.getBoundingClientRect().left);
  expect(filters.x + filters.width, 'Filters clear of the open transaction').toBeLessThanOrEqual(
    sideLeft,
  );
});

test('picks rows from their checkboxes, a range with Shift and every matching row from the dock, which shows their total and changes their category in a pop-up', async ({
  page,
}) => {
  const rows = history();
  rows[2] = {...rows[2], currency: 'USD', amount: '-10.00', amountInBaseCurrency: '-9.00'};
  rows[5] = {...rows[5], currency: 'GBP', amount: '-10.00', amountInBaseCurrency: null};
  rows[4] = {...rows[4], leftOutOfTotals: true};
  rows[1] = {...rows[1], cashFlowTreatment: 'INTERNAL', financialEventType: 'CURRENCY_EXCHANGE'};
  const requests = await mockLedger(page, rows);
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/transactions');
  await expect(listRows(page)).toHaveCount(50);
  const dock = page.getByRole('toolbar', {name: 'Selected transactions'});
  const summary = dock.getByTestId('selection-summary');
  const box = (index: number) => listRows(page).nth(index).getByRole('checkbox');
  const shown = (index: number) =>
    box(index).evaluate((element) => getComputedStyle(element).opacity);
  const tile = (index: number) =>
    listRows(page).nth(index).locator('[data-transaction-row] span.contents > *').first();

  await page.mouse.move(0, 0);
  expect(await shown(0)).toBe('0');
  await expect(tile(0)).toBeVisible();
  await listRows(page).nth(0).hover();
  expect(await shown(0)).toBe('1');
  await expect(tile(0)).toBeHidden();
  expect(await isRound(box(0))).toBe(true);

  await box(0).click();
  await expect(box(0)).toBeChecked();
  await expect(summary).toHaveText('1 selected · -€10.00');
  await page.mouse.move(0, 0);
  expect(await shown(0)).toBe('1');
  expect(await shown(1)).toBe('1');
  await box(3).click({modifiers: ['Shift']});
  for (const index of [0, 1, 2, 3]) await expect(box(index)).toBeChecked();
  await expect(summary).toHaveText('4 selected · -€29.00');
  await box(5).click({modifiers: ['Shift']});
  await expect(summary).toHaveText('6 selected');
  await box(5).click();
  await expect(summary).toHaveText('5 selected · -€29.00');
  await box(4).click();
  await expect(summary).toHaveText('4 selected · -€29.00');

  await dock.getByRole('button', {name: 'Category'}).click();
  await page.getByRole('option', {name: 'Housing and utilities'}).click();
  const popup = page.getByRole('dialog', {name: 'Change category'});
  await expect(popup.getByRole('heading')).toHaveText('Change 4 to Housing and utilities?');
  await popup.getByRole('button', {name: 'Change 4'}).click();
  await expect(dock).toHaveCount(0);
  expect(requests.bulkWrites).toEqual([
    {
      transactionIds: rows.slice(0, 4).map(({id}) => id),
      category: 'HOUSING_AND_UTILITIES',
      scope: 'SELECTED',
    },
  ]);
  await expect(listRows(page).nth(0).getByTestId('ledger-row-category')).toHaveText(
    'Housing and utilities',
  );

  await listRows(page).nth(1).hover();
  await box(1).click();
  await dock.getByRole('button', {name: 'Select 50 shown'}).click();
  await expect(summary).toHaveText('50 selected');
  await expect(box(49)).toBeChecked();
  // Chromium: centres a row it has to scroll to.
  const reached = listRows(page).nth(49).locator('button:not([role="checkbox"])');
  await pageScroller(page).evaluate(
    (scroller, bottom) => scroller.scrollBy(0, bottom),
    (await boxOf(reached)).y + (await boxOf(reached)).height - (await contentBox(page)).bottom,
  );
  const covered = await boxOf(reached);
  expect(covered.y + covered.height, 'the row starts under the dock').toBeGreaterThan(
    (await boxOf(dock)).y + 1,
  );
  await reached.focus();
  const [reachedBox, dockBox] = await Promise.all([boxOf(reached), boxOf(dock)]);
  expect(reachedBox.y + reachedBox.height).toBeLessThanOrEqual(dockBox.y + 1);
  await expect(listRows(page)).toHaveCount(100);
  await dock.getByRole('button', {name: 'Select 100 shown'}).click();
  await expect(summary).toHaveText('100 selected');
  await dock.getByRole('button', {name: 'Select all 120'}).click();
  await expect(summary).toHaveText('All 120 selected');
  await expect(dock.getByRole('button', {name: /^Select /})).toHaveCount(0);
  await box(0).click();
  await expect(summary).toHaveText('99 selected');

  await dock.getByRole('button', {name: 'Category'}).click();
  await expect(page.locator('[data-radix-popper-content-wrapper]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-radix-popper-content-wrapper]')).toHaveCount(0);
  await expect(summary).toHaveText('99 selected');
  await page.getByRole('searchbox', {name: 'Search transactions'}).focus();
  await page.keyboard.press('Escape');
  await expect(summary).toHaveText('99 selected');
  await listRows(page).nth(0).getByRole('checkbox').focus();
  await page.keyboard.press('Escape');
  await expect(dock).toHaveCount(0);
  await expect(page.getByRole('checkbox', {checked: true})).toHaveCount(0);
});

test.describe('on a phone', () => {
  test.use({viewport: {width: 390, height: 844}, hasTouch: true});

  test('holding a row starts picking, a tap then picks or drops a row, and Done ends it', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'A held finger is sent through Chromium CDP.');
    await mockLedger(page, history());
    await page.goto('/transactions');
    await expect(listRows(page)).toHaveCount(50);
    const cdp = await page.context().newCDPSession(page);
    const touch = async (
      type: 'touchStart' | 'touchMove' | 'touchEnd',
      at?: {x: number; y: number},
    ) => cdp.send('Input.dispatchTouchEvent', {type, touchPoints: at ? [at] : []});
    const middleOf = async (index: number) => {
      const row = await boxOf(listRows(page).nth(index).getByRole('button'));
      return {x: Math.round(row.x + row.width / 2), y: Math.round(row.y + row.height / 2)};
    };
    const tapRow = async (index: number) => {
      const {x, y} = await middleOf(index);
      await page.touchscreen.tap(x, y);
    };
    const box = (index: number) => listRows(page).nth(index).getByRole('checkbox');
    const summary = page.getByTestId('selection-summary').filter({visible: true});
    const dock = page.getByRole('toolbar', {name: 'Selected transactions'});
    const title = page.getByRole('searchbox', {name: 'Search transactions'});
    const details = page.getByTestId('bank-transaction-inspector');
    const leading = (index: number) =>
      listRows(page).nth(index).locator('[data-transaction-row] span.contents > *').first();

    const first = await middleOf(0);
    await touch('touchStart', first);
    await touch('touchMove', {x: first.x, y: first.y - 40});
    await page.waitForTimeout(600);
    await touch('touchEnd');
    await expect(summary).toHaveCount(0);
    await pageScroller(page).evaluate((scroller) => scroller.scrollTo(0, 0));
    await touch('touchStart', first);
    await touch('touchMove', {x: first.x - 40, y: first.y});
    await page.waitForTimeout(600);
    await touch('touchEnd');
    await expect(summary).toHaveCount(0);

    await pageScroller(page).evaluate((scroller) => scroller.scrollTo(0, 0));
    const tile = await boxOf(leading(1));
    await touch('touchStart', {
      x: Math.round(tile.x + tile.width / 2),
      y: Math.round(tile.y + tile.height / 2),
    });
    await expect(box(1)).toBeChecked();
    await touch('touchEnd');
    await expect(summary).toHaveText('1 selected · -€10.00');
    await expect(title).toBeHidden();
    await expect(dock).toBeVisible();
    await expect(details).toHaveCount(0);
    await expect(box(1)).toBeChecked();
    await expect(leading(4)).toBeHidden();

    await tapRow(2);
    await expect(summary).toHaveText('2 selected · -€20.00');
    await tapRow(1);
    await expect(box(1)).not.toBeChecked();
    await expect(summary).toHaveText('1 selected · -€10.00');
    await touch('touchStart', await middleOf(3));
    await expect(box(3)).toBeChecked();
    await touch('touchEnd');
    await expect(summary).toHaveText('2 selected · -€20.00');
    await tapRow(3);
    await expect(summary).toHaveText('1 selected · -€10.00');

    await page.getByRole('button', {name: 'Select all', exact: true}).tap();
    await expect(summary).toHaveText('50 selected · -€465.00');
    await page.getByRole('button', {name: 'All 120', exact: true}).tap();
    await expect(summary).toHaveText('All 120 selected');

    await page.getByRole('button', {name: 'Done'}).click();
    await expect(dock).toHaveCount(0);
    await expect(title).toBeVisible();
    await expect(page.getByRole('checkbox', {checked: true})).toHaveCount(0);
    await tapRow(2);
    await expect(details).toBeVisible();
    await details.getByRole('button', {name: 'Close transaction details'}).tap();
    await expect(details).toHaveCount(0);
    await expect(box(3)).toBeHidden();
  });

  test('a sheet keeps its search box in view while the on-screen keyboard opens over it and changes height', async ({
    page,
  }) => {
    await mockLedger(page, history());
    await page.goto('/transactions');
    await expect(listRows(page)).toHaveCount(50);
    // Playwright: no test browser shows a keyboard; a phone reports one by shrinking the visual viewport from below.
    const keyboard = (height: number) =>
      page.evaluate((shown) => {
        const viewport = window.visualViewport!;
        Object.defineProperty(viewport, 'height', {
          configurable: true,
          get: () => window.innerHeight - shown,
        });
        viewport.dispatchEvent(new Event('resize'));
      }, height);
    const inView = (field: Locator) =>
      field.evaluate((element) => {
        const box = element.getBoundingClientRect();
        return box.top >= 0 && box.bottom <= window.visualViewport!.height;
      });
    const dock = page.getByRole('toolbar', {name: 'Selected transactions'});
    const sheets = [
      {
        open: () => openTransactionFilter(page, 'Category'),
        search: page.getByRole('combobox', {name: 'Find category'}),
        top: 12,
      },
      {
        open: async () => {
          await startPicking(page, 0);
          await dock.getByRole('button', {name: 'Tag'}).click();
        },
        search: page.getByTestId('bulk-tag-sheet').getByRole('combobox'),
        top: 16,
      },
      {
        open: () => dock.getByRole('button', {name: 'Category'}).click(),
        search: page.getByRole('searchbox', {name: 'Search categories'}),
        top: 16,
      },
    ];
    for (const [index, {open, search, top}] of sheets.entries()) {
      await open();
      const sheet = page.getByRole('dialog');
      await sheet.evaluate((element) => {
        for (const animation of element.getAnimations()) {
          animation.pause();
          animation.currentTime = Number(animation.effect!.getComputedTiming().duration) / 4;
        }
      });
      await search.focus();
      await keyboard(320);
      await sheet.evaluate((element) => {
        for (const animation of element.getAnimations()) animation.finish();
      });
      await animationsSettled(sheet);
      await expect.poll(() => inView(search), `sheet ${index} over the keyboard`).toBe(true);
      expect((await boxOf(sheet)).y, `sheet ${index} over the keyboard`).toBe(top);
      await keyboard(250);
      await expect.poll(() => inView(search), `sheet ${index} over a shorter keyboard`).toBe(true);
      await search.blur();
      await keyboard(0);
      await expect
        .poll(async () => {
          const {y, height} = await boxOf(sheet);
          return y + height;
        }, `sheet ${index} with the keyboard closed`)
        .toBe(page.viewportSize()!.height);
      // Browsers: a browser bar or a rounded pixel also shortens the visual viewport.
      const limit = () => sheet.evaluate((element) => getComputedStyle(element).maxHeight);
      const ownLimit = await limit();
      await keyboard(40);
      expect(await limit(), `sheet ${index} with no keyboard`).toBe(ownLimit);
      await keyboard(0);
      await page.keyboard.press('Escape');
      if (index === 0) await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
  });

  test('the search box shows its whole focus outline, and turning the phone keeps what is being typed', async ({
    page,
  }) => {
    await mockLedger(page, history());
    await page.goto('/transactions');
    await expect(listRows(page)).toHaveCount(50);
    const title = page.getByRole('heading', {name: 'Transactions', level: 1});
    const search = page.getByRole('searchbox', {name: 'Search transactions'});
    await search.tap();
    await expect(search).toBeFocused();
    const field = search.locator('xpath=ancestor::*[@data-field][1]');
    expect(
      await field.evaluate((element) => {
        const {outlineWidth, outlineOffset, outlineStyle} = getComputedStyle(element);
        return {
          drawn: outlineStyle !== 'none',
          top:
            element.getBoundingClientRect().top -
            parseFloat(outlineWidth) -
            parseFloat(outlineOffset),
        };
      }),
    ).toMatchObject({drawn: true});
    await page.clock.pauseAt(new Date((await page.evaluate(() => Date.now())) + 1000));
    await search.pressSequentially('rai');
    await page.setViewportSize({width: 844, height: 390});
    await expect(search).toHaveValue('rai');
    await expect(search).toBeFocused();
    await page.clock.resume();
    await page.setViewportSize({width: 390, height: 844});
    await expect(title).toBeVisible();
    await expect(search).toBeFocused();
    await expect(search).toHaveValue('rai');
  });

  test('turning the phone keeps the tag being typed for selected rows', async ({page}) => {
    await page.setViewportSize({width: 390, height: 844});
    await mockLedger(page, history());
    await page.goto('/transactions');
    await expect(listRows(page)).toHaveCount(50);
    await startPicking(page, 0);
    const dock = page.getByRole('toolbar', {name: 'Selected transactions', includeHidden: true});
    await dock.getByRole('button', {name: 'Tag'}).click();
    const tag = page.getByTestId('bulk-tag-sheet').getByRole('combobox');
    await tag.fill('Rome trip');
    await page.setViewportSize({width: 667, height: 375});
    await expect
      .poll(() => dock.evaluate((element) => !!element.closest('[data-page-scroller]')))
      .toBe(true);
    await expect(tag).toBeVisible();
    await expect(tag).toHaveValue('Rome trip');
  });

  test('a row held while the search box has focus starts picking, and Done brings the search line back with the search in force', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'A held finger is sent through Chromium CDP.');
    const requests = await mockLedger(page, history());
    await page.goto('/transactions');
    await expect(listRows(page)).toHaveCount(50);
    const toolbar = page.getByTestId('transactions-toolbar');
    const field = page.getByRole('searchbox', {name: 'Search transactions'});
    await field.tap();
    await page.keyboard.type('Shop');
    await expect.poll(() => last(requests.list)?.get('filter[search]')).toBe('Shop');
    await expect(field).toBeFocused();

    const cdp = await page.context().newCDPSession(page);
    const held = await boxOf(listRows(page).nth(1).getByRole('button'));
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [
        {x: Math.round(held.x + held.width / 2), y: Math.round(held.y + held.height / 2)},
      ],
    });
    await expect(listRows(page).nth(1).getByRole('checkbox')).toBeChecked();
    await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
    await expect(page.getByTestId('selection-summary').filter({visible: true})).toHaveText(
      '1 selected · -€10.00',
    );
    await expect(field).toBeHidden();

    await page.getByRole('button', {name: 'Done'}).click();
    await expect(field).toHaveValue('Shop');
    await expect(toolbar.getByRole('button', {name: /^Filters/})).toBeVisible();
    await expect(page).toHaveURL(/search=Shop/);
    expect(last(requests.list)?.get('filter[search]')).toBe('Shop');
  });

  test('the header holds the title, the dates and More on one line, with the search and Filters on the line under it, all in reach of a thumb', async ({
    page,
  }) => {
    await mockLedger(page, history());
    await page.goto('/transactions');
    await expect(listRows(page)).toHaveCount(50);
    const toolbar = page.getByTestId('transactions-toolbar');
    const title = page.getByRole('heading', {name: 'Transactions', level: 1});
    const header = [
      title,
      page.getByRole('button', {name: 'Dates: All time'}),
      page.getByRole('button', {name: 'More', exact: true}),
    ];
    const line = [
      toolbar.getByRole('searchbox', {name: 'Search transactions'}),
      toolbar.getByRole('button', {name: /^Filters/}),
    ];
    const [titleBox, dates, more] = await Promise.all(header.map(boxOf));
    const [search, filters] = await Promise.all(line.map(boxOf));
    for (const target of [dates, more, search, filters])
      expect(target.height, 'a touch target').toBeGreaterThanOrEqual(44);
    expect(dates.x).toBeGreaterThanOrEqual(titleBox.x + titleBox.width);
    expect(more.x).toBeGreaterThanOrEqual(dates.x + dates.width);
    for (const target of [dates, more])
      expect(
        Math.abs(target.y + target.height / 2 - titleBox.y - titleBox.height / 2),
      ).toBeLessThan(titleBox.height / 2);
    expect(more.x + more.width).toBeLessThanOrEqual(390);
    expect(search.y).toBeGreaterThanOrEqual(
      Math.max(dates.y + dates.height, more.y + more.height) - 1,
    );
    expect(Math.abs(search.y + search.height / 2 - filters.y - filters.height / 2)).toBeLessThan(1);
    expect(filters.x).toBeGreaterThanOrEqual(search.x + search.width);
    expect(filters.x + filters.width).toBeLessThanOrEqual(390);
    await expect(uncategorizedChip(page)).toBeVisible();
    expect((await boxOf(uncategorizedChip(page))).y).toBeGreaterThanOrEqual(
      search.y + search.height,
    );

    await page.getByRole('button', {name: 'More', exact: true}).tap();
    const menu = page.getByRole('dialog', {name: 'Transactions'});
    const items = menu.getByRole('button', {name: /^(Select|Export this view)$/});
    await expect(items).toHaveText(['Select', 'Export this view']);
    await animationsSettled(menu);
    for (const item of await items.all())
      expect((await boxOf(item)).height).toBeGreaterThanOrEqual(44);
    await expectNoHorizontalOverflow(page);
  });
});

for (const width of [1440, 1000, 390, 320]) {
  test(`with every filter in force at ${width}px, the search line stays pinned above the scrolled rows, and the chips, the Filters sheet and the list fit`, async ({
    page,
  }) => {
    const {search, chips, toolbar, october} = await everyFilterInForce(page);
    await storeTheme(page, width === 320 ? 'dark' : 'light');
    await page.setViewportSize({width, height: 900});
    await page.goto(`/transactions?${search}`);
    await expect(chips).toHaveCount(9);
    await expect(
      page.getByRole('button', {
        name: 'Remove category, Housing and utilities, Taxes and government',
      }),
    ).toBeVisible();
    await expect(page.getByTestId('bank-transactions-summary-strip')).toContainText(
      /^114 transactions/,
    );
    const main = await boxOf(page.locator('main'));
    for (const chip of await chips.all()) {
      const box = await boxOf(chip);
      expect(box.x + box.width, `${width}px chip inside the page`).toBeLessThanOrEqual(
        main.x + main.width + 1,
      );
    }
    const barTop = (await boxOf(toolbar)).y;
    await scrollPage(page, (await boxOf(october)).y + 200);
    const bar = await boxOf(toolbar);
    expect(Math.round(bar.y), `${width}px search line pinned`).toBe(
      Math.round(Math.min(barTop, bar.y)),
    );
    expect(await coversRows(toolbar), `${width}px rows pass under the search line`).toBe(true);
    expect(await brokenAmounts(page.locator('main'))).toEqual([]);
    await expectNoHorizontalOverflow(page);

    const layer = await openFilters(page);
    await animationsSettled(layer);
    const layerBox = await boxOf(layer);
    expect(layerBox.y).toBeGreaterThanOrEqual(0);
    expect(layerBox.y + layerBox.height).toBeLessThanOrEqual(900 + 1);
    for (const facet of await layer.locator('[data-facet]').all()) {
      const box = await boxOf(facet);
      expect(box.x + box.width, `${width}px filter row`).toBeLessThanOrEqual(
        layerBox.x + layerBox.width + 1,
      );
      expect(await facet.evaluate(childrenInside)).toBe(true);
    }
    await expectNoHorizontalOverflow(page);
    await page.keyboard.press('Escape');
    await expect(layer).toBeHidden();
  });
}
