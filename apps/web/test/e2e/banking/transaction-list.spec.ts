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
  expectFailedPageRetried,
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
  // The mock connection has no logo of its own, so the details look its bank up in the provider's list.
  await mockJson(page, '**/bank-connections/aspsps', []);
  await mockBankRefresh(page);
  // A merchant filter names its merchant; one with no rows left answers 404 and its chip says One merchant.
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
const summaryLine = (page: Page) => page.getByTestId('bank-transactions-summary-strip');
const last = <T>(items: T[]) => items[items.length - 1];
const textOf = (locator: Locator) =>
  locator.evaluate((element: HTMLElement) => element.innerText.replace(/\s+/g, ' ').trim());

/** How a search box inside a menu, a panel or a pop-up is drawn: one borderless line over a hairline. */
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

const ALL_TOTALS = 'All dates 120 transactions Spent €1,190.00 Income +€25.00 Net -€1,165.00';
const SHOPPING_TOTALS = 'All dates 40 transactions Spent €400.00 Income €0.00 Net -€400.00';

test('groups rows by day under each day’s total and loads fifty more at a time', async ({page}) => {
  // Rows sit under the day they were made: a row not yet booked under today, and a card payment made on Sunday
  // but booked today under Sunday.
  const unbooked = row(120, '2026-11-10', {
    bookingDate: null,
    displayDescription: 'Example Pending',
  });
  const paidSunday = row(121, '2026-11-10', {
    transactionDate: '2026-11-08',
    date: '2026-11-08',
    displayDescription: 'Example Paid Sunday',
  });
  // They take the place of two 1 October rows, so the first page still ends in December.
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
  await expect(ledger(page).getByRole('heading')).toHaveText([
    'Today',
    'Yesterday',
    'Sunday 8 November',
    'Thursday 1 October',
    'Wednesday 31 December 2025',
  ]);
  // A day's rows are lines under its heading, edge to edge, with no card around them.
  const todayList = page.getByRole('region', {name: 'Today', exact: true}).getByRole('list');
  await expect(todayList).toHaveCSS('border-top-width', '0px');
  await expect(todayList).toHaveCSS('border-top-left-radius', '0px');
  // A category is its line icon in its own colour beside its name, with no tile of its own.
  const rowOf = (transaction: Row) => page.getByTestId(`bank-transaction-row-${transaction.id}`);
  const mark = (transaction: Row) =>
    rowOf(transaction).getByTestId('ledger-row-category').getByTestId('ledger-row-category-mark');
  const colourOf = (className: string) =>
    page.evaluate((name) => {
      const probe = document.body.appendChild(document.createElement('span'));
      probe.className = name;
      const {color} = getComputedStyle(probe);
      probe.remove();
      return color;
    }, className);
  const grey = await colourOf('text-muted-foreground');
  await expect(rowOf(ledgerRows[0]).getByTestId('ledger-row-category')).toHaveText('Shopping');
  await expect(mark(ledgerRows[0]).locator('svg')).toBeVisible();
  await expect(mark(ledgerRows[0])).toHaveCSS('color', await colourOf('text-category-shopping'));
  await expect(mark(ledgerRows[0])).toHaveCSS('border-top-width', '0px');
  await expect(mark(ledgerRows[0])).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  // Own transfers and rows without a category show a grey icon, on the tile every row without a logo gets:
  // its colour as the icon, at 30% as the border and at 10% as the fill.
  const tileOf = (transaction: Row) =>
    rowOf(transaction)
      .getByTestId('merchant-logo-tile')
      .evaluate((tile) => {
        const {color, borderTopColor, backgroundColor} = getComputedStyle(tile);
        const alpha = (value: string) => value.match(/\/ ([\d.]+)\)$/)?.[1];
        return {color, border: alpha(borderTopColor), fill: alpha(backgroundColor)};
      });
  for (const [transaction, label] of [
    [ledgerRows[2], 'Own transfer'],
    [ledgerRows[3], 'Uncategorized'],
  ] as const) {
    await expect(rowOf(transaction).getByTestId('ledger-row-category')).toHaveText(label);
    await expect(mark(transaction).locator('svg')).toBeVisible();
    await expect(mark(transaction)).toHaveCSS('color', grey);
    expect(await tileOf(transaction), label).toEqual({color: grey, border: '0.3', fill: '0.1'});
  }
  expect(await tileOf(ledgerRows[0])).toEqual({
    color: await colourOf('text-category-shopping'),
    border: '0.3',
    fill: '0.1',
  });
  // An uncategorized row shows an alert icon in the warning colour where its category's icon would be.
  await expect(rowOf(ledgerRows[1]).getByTestId('ledger-row-category')).toHaveText('Uncategorized');
  await expect(mark(ledgerRows[1]).locator('svg.lucide-circle-alert')).toBeVisible();
  await expect(mark(ledgerRows[1])).toHaveCSS('color', await colourOf('text-warning'));
  await expect(mark(ledgerRows[1])).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  expect((await boxOf(mark(ledgerRows[1]))).width).toBe((await boxOf(mark(ledgerRows[0]))).width);
  // Each day header carries what that day spent and earned, over the days the list has loaded.
  await expect(ledger(page).getByTestId('ledger-day-total')).toHaveText([
    'Day total -€30.00',
    'Day total -€20.00',
    'Day total -€20.00 · +€25.00',
    'Day total -€400.00',
    'Day total -€20.00',
  ]);
  expect(last(requests.dayTotals)?.get('filter[date][from]')).toBe('2025-12-31');
  expect(last(requests.dayTotals)?.get('filter[date][to]')).toBe('2026-11-10');
  await expect.poll(() => textOf(summaryLine(page))).toBe(ALL_TOTALS);
  const colorOf = (locator: Locator) =>
    locator.evaluate((element) => getComputedStyle(element).color);
  const income = await colorOf(summaryLine(page).getByText('+€25.00', {exact: true}));
  const sundayIn = page
    .getByRole('region', {name: 'Sunday 8 November', exact: true})
    .getByTestId('ledger-day-total')
    .getByText('+€25.00', {exact: true});
  expect(await colorOf(sundayIn)).toBe(income);
  expect(await colorOf(ledger(page).getByTestId('ledger-day-total').first())).not.toBe(income);

  const loadMore = page.getByRole('button', {name: 'Load more'});
  await loadMore.click();
  await expect(listRows(page)).toHaveCount(100);
  expect(last(requests.list)?.get('pagination[pageIndex]')).toBe('1');
  expect(last(requests.list)?.get('pagination[pageSize]')).toBe('50');
  await loadMore.click();
  await expect(listRows(page)).toHaveCount(120);
  await expect(loadMore).toBeHidden();
  await expect.poll(() => last(requests.dayTotals)?.get('filter[date][from]')).toBe('2025-06-01');
  // A day that runs across pages stays one section, under one total.
  const june = page.getByRole('region', {name: 'Sunday 1 June 2025', exact: true});
  await expect(june).toHaveCount(1);
  await expect(june.getByTestId('ledger-day-total')).toHaveText('Day total -€700.00');
  const today = page.getByRole('region', {name: 'Today', exact: true});
  await expect(today).toHaveCount(1);
  await expect(today.getByTestId(/^bank-transaction-row-/)).toHaveCount(3);
  await expect(today.getByTestId(`bank-transaction-row-${unbooked.id}`)).toBeVisible();
  const sunday = page.getByRole('region', {name: 'Sunday 8 November', exact: true});
  await expect(sunday.getByTestId(`bank-transaction-row-${paidSunday.id}`)).toBeVisible();

  // A row loaded later opens at once from the list while its details load.
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  const later = ledgerRows[110];
  await page.route(`**/bank-transactions/${later.id}`, async (route) => {
    await held;
    await fulfillJson(route, later);
  });
  try {
    await page.getByTestId(`bank-transaction-row-${later.id}`).getByRole('button').click();
    const inspector = page.getByTestId('bank-transaction-inspector');
    await expect(inspector.getByRole('heading', {name: 'Example Shop 111'})).toBeVisible();
  } finally {
    release();
  }
  await page.keyboard.press('Escape');

  await openTransactionFilter(page, 'Newest first', 'Sort by');
  await page.getByRole('radio', {name: 'Largest in first'}).click();
  await closeTransactionFilters(page);
  await expect(ledger(page).getByRole('heading')).toHaveCount(0);
  await expect(page.getByRole('list', {name: 'Transactions'})).toBeVisible();
  await expect(listRows(page).first()).toContainText('Example Shop 6');
  await expect(listRows(page).first()).toContainText('8 Nov');
  await expect(listRows(page)).toHaveCount(50);
});

test.describe('west of UTC', () => {
  test.use({timezoneId: 'America/New_York'});

  test('the summary line keeps its figures until both the filtered list and its totals arrive', async ({
    page,
  }) => {
    const requests = await mockLedger(page, history());
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto('/transactions');
    const totals = summaryLine(page);
    await expect.poll(() => textOf(totals)).toBe(ALL_TOTALS);

    // Record every reading the line shows from here on; it is replaced as a whole when the figures change.
    await totals.evaluate((element: HTMLElement) => {
      const parent = element.parentElement!;
      const read = () =>
        (
          parent.querySelector<HTMLElement>('[data-testid="bank-transactions-summary-strip"]')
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
    // The totals arrive after the list; until both are in, the previous figures stay.
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/bank-transactions/totals?**', async (route) => {
      await held;
      await route.fallback();
    });
    await openTransactionFilter(page, 'Categories');
    await page.getByRole('option', {name: 'Shopping', exact: true}).click();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('bank-transaction-filters')).toBeHidden();
    try {
      await expect.poll(() => last(requests.list)?.get('filter[categories][]')).toBe('SHOPPING');
      await expect(listRows(page).nth(1)).toContainText('Example Shop 4');
      expect(await textOf(totals)).toBe(ALL_TOTALS);
    } finally {
      release();
    }
    await expect.poll(() => textOf(totals)).toBe(SHOPPING_TOTALS);
    expect(await page.evaluate(() => Reflect.get(window, 'totalsLines') as string[])).toEqual([
      ALL_TOTALS,
      SHOPPING_TOTALS,
    ]);
    expect(last(requests.totals)?.get('filter[categories][]')).toBe('SHOPPING');
  });

  test("a day header shows only its own filter's total, none while it loads", async ({page}) => {
    const requests = await mockLedger(page, history());
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto(`/transactions?categories=${encodeURIComponent('["SHOPPING"]')}`);
    await expect.poll(() => textOf(summaryLine(page))).toBe(SHOPPING_TOTALS);
    let releaseDays!: () => void;
    const daysHeld = new Promise<void>((resolve) => (releaseDays = resolve));
    await page.route('**/bank-transactions/day-totals?**', async (route) => {
      await daysHeld;
      await route.fallback();
    });
    await openTransactionFilter(page, 'Categories');
    await page.getByRole('option', {name: 'Groceries', exact: true}).click();
    await page.keyboard.press('Escape');
    try {
      await expect
        .poll(() => last(requests.list)?.getAll('filter[categories][]'))
        .toEqual(['SHOPPING', 'GROCERIES']);
      await expect(listRows(page)).toHaveCount(50);
      await expect(page.getByRole('region', {name: 'Today', exact: true})).toBeVisible();
      await expect(ledger(page).getByTestId('ledger-day-total')).toHaveCount(0);
    } finally {
      releaseDays();
    }
    await expect(
      page.getByRole('region', {name: 'Today', exact: true}).getByTestId('ledger-day-total'),
    ).toHaveText('Day total -€10.00');
    await page.getByRole('button', {name: 'Remove filter: Shopping, Groceries'}).click();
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
      const datePanel = await openTransactionFilter(page, 'Date');
      await datePanel.getByRole('radio', {name: 'This month', exact: true}).click();
      await page.keyboard.press('Escape');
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
    await expect.poll(() => textOf(totals)).toMatch(/^This month 6 transactions Spent /);
    expect(last(requests.totals)?.get('filter[date][from]')).toBe('2026-11-01');
    expect(last(requests.totals)?.get('filter[date][to]')).toBe('2026-11-10');
    await page.goto(`/transactions?date=${encodeURIComponent(JSON.stringify({to: '2026-11-09'}))}`);
    await expect.poll(() => textOf(totals)).toMatch(/^Until 9 Nov 2026 118 transactions Spent /);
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
      await expect.poll(() => textOf(totals)).toMatch(/^9 Nov 2026 2 transactions Spent /);
      await expect(page.getByRole('button', {name: 'Remove filter: 9 Nov 2026'})).toBeVisible();
      await expect.poll(() => last(requests.totals)?.get('filter[date][from]')).toBe('2026-11-09');
      expect(last(requests.list)?.get('filter[date][from]')).toBe('2026-11-09');
      expect(last(requests.list)?.get('filter[date][to]')).toBe('2026-11-09');
      expect(last(requests.totals)?.get('filter[date][to]')).toBe('2026-11-09');
      await expect(listRows(page)).toHaveCount(2);
      await expect(listRows(page)).toContainText(['Example Shop 3', 'Example Shop 4']);
    }
    await page.goto(`/transactions?date=${encodeURIComponent(JSON.stringify({to: '2026-11-10'}))}`);
    await expect
      .poll(() => textOf(totals))
      .toBe(ALL_TOTALS.replace('All dates', 'Until 10 Nov 2026'));
    // The same figures under other dates change only the label, in place, without the line fading in again.
    const sameFigures = await totals.elementHandle();
    await page.getByRole('button', {name: 'Remove filter: Until 10 Nov 2026'}).click();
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
      await openTransactionFilter(page, 'Categories');
      await page.getByRole('option', {name: 'Education', exact: true}).click();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('heading', {name: 'No matching transactions'})).toBeVisible();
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
  const allDates = 'All dates 40 transactions Spent €370.00 Income €0.00 Net -€370.00';
  await expect
    .poll(() => textOf(totals))
    .toBe(`${allDates} 3 transactions aren't included in EUR totals`);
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
    const datePanel = await openTransactionFilter(page, 'Date');
    await datePanel.getByRole('radio', {name: 'This month', exact: true}).click();
    await page.keyboard.press('Escape');
    await expect.poll(() => last(requests.list)?.get('filter[date][from]')).toBe('2026-11-01');
    expect(last(requests.list)?.get('filter[date][to]')).toBe('2026-11-10');
    expect(last(requests.list)?.getAll('filter[categories][]')).toEqual(['SHOPPING']);
    await expect(listRows(page)).toHaveCount(2);
    await expect(listRows(page)).toContainText(['Example Shop 1', 'Example Shop 4']);
    await expect.poll(() => textOf(totals)).toBe(allDates);
    await expect(page.getByTestId('missing-base-amounts-link')).toHaveCount(0);
  } finally {
    release();
  }
  await expect
    .poll(() => textOf(totals))
    .toBe(
      "This month 2 transactions Spent €10.00 Income €0.00 Net -€10.00 1 transaction isn't included in EUR totals",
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
  await expect(totals.getByRole('definition').first()).toHaveText('1 transaction');
  expect(last(requests.totals)?.get('filter[baseAmount]')).toBe('MISSING');
  expect(last(requests.totals)?.get('filter[date][from]')).toBe('2026-11-01');
  expect(last(requests.totals)?.get('filter[date][to]')).toBe('2026-11-10');
  expect(last(requests.totals)?.getAll('filter[categories][]')).toEqual(['SHOPPING']);
  await expect(page.getByTestId('missing-base-amounts-link')).toHaveCount(0);
  await page.getByRole('button', {name: 'Remove filter: Not in EUR totals'}).click();
  await expect(page).not.toHaveURL(/baseAmount/);
  await expect(totals.getByRole('definition').first()).toHaveText('2 transactions');
});

test('opens a row in the rail beside the list, lists the uncategorized rows from the count by the title and settles them by picking a category, and keeps chips in the address', async ({
  page,
}) => {
  // The failed row has the same payee as one the AI could not place, so categorizing one offers the other.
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
  // Once the rail has slid in and the list has narrowed, they sit side by side, the rail a card 8px inside the window.
  await expect
    .poll(async () => {
      const [list, railBox, pageRight] = await Promise.all([
        boxOf(ledger(page)),
        boxOf(rail),
        page.evaluate(() => document.body.getBoundingClientRect().right),
      ]);
      return {
        beside: railBox.x >= list.x + list.width,
        narrowed: list.width < fullList.width,
        edges: [railBox.y, railBox.height, pageRight - railBox.x - railBox.width],
      };
    })
    .toEqual({beside: true, narrowed: true, edges: [8, 900 - 16, 8]});
  await expect.poll(() => textOf(summaryLine(page))).toBe(ALL_TOTALS);
  await page.reload();
  await expect(rail.getByRole('heading', {name: 'Example Shop 3'})).toBeVisible();
  // Moving from row to row in the rail, one Close returns to the full-width list.
  await page.getByTestId(`bank-transaction-row-${rows[3].id}`).getByRole('button').click();
  await expect(rail.getByRole('heading', {name: 'Example Shop 4'})).toBeVisible();
  await rail.getByRole('button', {name: 'Close transaction details'}).click();
  await expect(page).not.toHaveURL(/transactionId/);
  await expect(rail).toHaveCount(0);
  await expect.poll(async () => (await boxOf(ledger(page))).width).toBe(fullList.width);

  await expect(transactionsUncategorized(page, 3)).toBeVisible();
  // The count by the title is the way in; once its list shows, the filter chip stands for it.
  await expect(uncategorizedChip(page)).toHaveText('3 uncategorized');
  await expect(page.getByTestId('transactions-toolbar').getByRole('button')).toContainText([
    '3 uncategorized',
  ]);
  // An older link's name for the list opens it, and its chip takes the filter off again.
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
  await expect(summaryLine(page)).toHaveCount(0);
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
  // The corrected row leaves the list at once, before the list's refresh answers.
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

  // Rows without a category are no category to filter by.
  const menu = await openTransactionFilter(page, 'Categories');
  await expect(menu.getByRole('option', {name: 'Uncategorized'})).toHaveCount(0);
  await page.getByRole('option', {name: 'Shopping', exact: true}).click();
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/categories=%5B%22SHOPPING%22%5D/);
  await expect.poll(() => textOf(summaryLine(page))).toBe(SHOPPING_TOTALS);
  expect(last(requests.dayTotals)?.get('filter[categories][]')).toBe('SHOPPING');
  await page.reload();
  await expect(page.getByRole('button', {name: 'Remove filter: Shopping'})).toBeVisible();
  await page.getByRole('button', {name: 'Remove filter: Shopping'}).click();
  await expect(page).not.toHaveURL(/categories=/);
  await expect.poll(() => textOf(summaryLine(page))).toBe(ALL_TOTALS);
});

test('on a desktop, Categorize is a narrow dialog: suggestions first, picked by number, and the other payments picked one by one', async ({
  page,
}) => {
  // Two more rows have the payee of the first row to check, which the AI left with two suggestions.
  // Each row carries a bank description of about 580 characters over ten lines.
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
  // On a desktop, Categorize is a dialog over the list: the transaction stays put over one category per row, and
  // ← and → step through without lighting Close.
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
  // The bank's text keeps to two lines.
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
  // While a search hides the suggestions, their keys pick nothing.
  const search = walk.getByRole('searchbox', {name: 'Search categories'});
  await search.fill('tax');
  await expect(categories.getByRole('list', {name: 'Suggested'})).toHaveCount(0);
  await categories.getByRole('button', {name: 'Taxes and government'}).focus();
  await page.keyboard.press('2');
  await search.fill('');
  await expect(categories.getByRole('list', {name: 'Suggested'})).toBeVisible();
  expect(requests.writes).toEqual([]);
  await walk.getByTestId('one-by-one-card').click();
  // 2 picks the second suggestion. The other payments are ticked one by one; Escape leaves only that step.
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
  // Skipped to its end in a short window, the walk's last page scrolls with the app's own thin bar.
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
  // Close stepped back to the list, so Back leaves the page rather than open Categorize again.
  await page.goBack();
  await expect(page).not.toHaveURL(/\/transactions/);
});

test('one Close leaves the rail and keeps a list changed beside it, after a link to a row or a link inside its details', async ({
  page,
}) => {
  // Four trips through the rail, each waiting out its animation: WebKit takes about 10 s.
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
  // A transfer's details show each leg's bank.
  await mockJson(page, '**/bank-connections/aspsps', []);
  await page.setViewportSize({width: 1440, height: 900});
  const rail = page.getByRole('complementary', {name: 'Transaction details'});

  const close = rail.getByRole('button', {name: 'Close transaction details'});

  // A link to one row, then another row opened from the list: after a reload, one Close leaves the rail.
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
  await expect(summaryLine(page)).toHaveCount(0);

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
  await expect(note).toContainText(
    '2 transactions are over the AI limit and will be categorized from 3 Dec. You can choose their categories yourself now. AI allowance',
  );
  const [titleRow, shown] = await Promise.all([
    boxOf(page.getByTestId('transactions-toolbar')),
    boxOf(note),
  ]);
  expect(shown.y - (titleRow.y + titleRow.height)).toBeCloseTo(16, 1);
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

  // Categorize walks the waiting rows too; skipped ones keep waiting.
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
  await expect(note).toContainText(
    '1 transaction is over the AI limit and will be categorized from 15 Jan 2027. You can choose their categories yourself now. AI allowance',
  );
  await rail.getByRole('button', {name: 'Close transaction details'}).click();

  await note.getByRole('button', {name: 'Close'}).click();
  await expect(note).toHaveCount(0);
  await page.reload();
  await expect(listed).toHaveCount(1);
  await expect(note).toHaveCount(0);

  // Rows that start waiting while the note is closed join the closed ones.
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
  // Once every row it knew of is categorized, rows still waiting show it again, without a moment where none waited.
  rows[5] = {
    ...rows[5],
    category: 'GROCERIES',
    categoryStatus: 'COMPLETED',
    categoryWaitingUntil: null,
  };
  waiting(4, '2027-03-01');
  await page.reload();
  await expect(note).toContainText(
    '1 transaction is over the AI limit and will be categorized from 1 Mar 2027. You can choose their categories yourself now. AI allowance',
  );

  await page.setViewportSize({width: 390, height: 844});
  await expect(row(4).getByTestId('ledger-row-meta-category')).toHaveText('Waiting');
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

test('the filter menu lists the filters and the order, and opens one filter’s options beside it under a fixed search', async ({
  page,
}) => {
  await mockLedger(page, history(), {accounts: 'several'});
  // A twin of the current account, same name, bank and currency: each still has its own row.
  await mockBankConnections(page, [
    {
      ...connection('several'),
      bankAccounts: [
        ...connection('several').bankAccounts,
        {...CURRENT_ACCOUNT, id: '00000000-0000-4000-8000-000000000096'},
      ],
    },
  ]);
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/transactions');

  await page.getByTestId('bank-transaction-filters-trigger').click();
  const panel = page.getByTestId('bank-transaction-filters');
  await animationsSettled(panel);
  const list = page.getByTestId('bank-transaction-filters-list');
  const pane = page.getByTestId('bank-transaction-filters-pane');
  const filters = list.getByRole('listitem').getByRole('button');
  await expect(filters).toHaveText([
    'Date',
    'Categories',
    'Merchant',
    'Bank accounts',
    'Amount',
    'Cash flow',
    'Tags',
    'Category source',
    'Newest first',
  ]);
  await expect(list.getByRole('heading')).toHaveText(['Filter by', 'Sort by']);
  await expect(pane).toHaveCount(0);
  const listBox = await boxOf(list);

  const scrollers = () =>
    pane.evaluate((root) => ({
      areas: root.querySelectorAll('[data-radix-scroll-area-viewport]').length,
      nested: [...root.querySelectorAll('*')].filter((element) => {
        const {overflowY} = getComputedStyle(element);
        return (
          /(auto|scroll)/.test(overflowY) &&
          element.scrollHeight > element.clientHeight + 1 &&
          !element.matches('[data-radix-scroll-area-viewport]')
        );
      }).length,
    }));
  const viewport = pane.locator('[data-radix-scroll-area-viewport]');

  await openTransactionFilter(page, 'Date');
  // The panel opens beside the menu, which stays where it was with the open row marked.
  const dateBox = await boxOf(pane);
  expect(dateBox.x + dateBox.width).toBeLessThan(listBox.x);
  expect(dateBox.y).toBe(listBox.y);
  expect(await boxOf(list)).toEqual(listBox);
  await expect(filters.first()).toHaveAttribute('aria-expanded', 'true');
  // The ready-made ranges fit without scrolling.
  expect(await viewport.evaluate((element) => element.scrollHeight <= element.clientHeight)).toBe(
    true,
  );

  await openTransactionFilter(page, 'Categories');
  await expect(filters.first()).toHaveAttribute('aria-expanded', 'false');
  await expect.poll(scrollers).toEqual({areas: 1, nested: 0});
  const fullHeight = (await boxOf(pane)).height;
  const search = pane.getByPlaceholder('Search categories…');
  const searchBefore = await boxOf(search);
  await viewport.hover();
  await page.mouse.wheel(0, 400);
  await expect.poll(() => viewport.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  expect((await boxOf(search)).y).toBeCloseTo(searchBefore.y, 0);
  await page.mouse.wheel(0, -2000);
  for (const name of ['Home improvement', 'Taxes and government'])
    await pane.getByRole('option', {name, exact: true}).click();
  await expect(filterChip(page, 'Home improvement, Taxes and government')).toBeVisible();
  // The row names the first value and counts the rest, inside the menu's width.
  await expect(filters.nth(1)).toHaveText('CategoriesHome improvement +1');
  const row = await boxOf(filters.nth(1));
  expect(row.x + row.width).toBeLessThanOrEqual(listBox.x + listBox.width);
  expect(
    await filters.nth(1).evaluate((element) => element.scrollWidth <= element.clientWidth),
  ).toBe(true);
  await pane.getByRole('button', {name: 'Reset Categories', exact: true}).click();
  await expect(filters.nth(1)).toHaveText('Categories');
  await expect(page).not.toHaveURL(/categories=/);
  await pane.getByRole('option', {name: 'Home improvement', exact: true}).click();

  await openTransactionFilter(page, 'Bank accounts');
  await expect.poll(scrollers).toEqual({areas: 1, nested: 0});
  const accounts = pane.getByRole('option');
  await expect(accounts).toHaveCount(3);
  // A list this short has no search box.
  await expect(pane.getByRole('combobox')).toHaveCount(0);
  await expect(accounts.first()).toHaveText(
    `${CURRENT_ACCOUNT.details}${MOCK_CONNECTION.aspspName}·EUR`,
  );
  expect((await boxOf(pane)).height).toBeLessThan(fullHeight);
  await accounts.nth(2).hover();
  await expect(accounts.nth(2)).toHaveAttribute('data-selected', 'true');
  await expect(accounts.first()).not.toHaveAttribute('data-selected', 'true');
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(page).toHaveURL(/categories=%5B%22HOME_IMPROVEMENT%22/);
});

test('a panel opened from one found filter shows every option beside a menu that stays put', async ({
  page,
}) => {
  await mockLedger(page, history());
  // The search also looks for merchants; an unmocked request reaches the API and signs out.
  await page.route(/\/merchants\?/, (route) =>
    fulfillJson(route, {baseCurrency: 'EUR', merchants: [], total: 0}),
  );
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/transactions');
  await page.getByTestId('bank-transaction-filters-trigger').click();
  await animationsSettled(page.getByTestId('bank-transaction-filters'));
  const list = page.getByTestId('bank-transaction-filters-list');
  const pane = page.getByTestId('bank-transaction-filters-pane');
  await list.getByRole('searchbox', {name: 'Search filters'}).fill('sort');
  await expect(list.getByRole('listitem')).toHaveCount(1);
  const menu = await boxOf(list);
  await list.getByRole('button', {name: /^Newest first/}).click();
  const orders = pane.getByRole('radio');
  await expect(orders).toHaveCount(4);
  const paneBox = await boxOf(pane);
  for (const order of await orders.all()) {
    const box = await boxOf(order);
    expect(box.y).toBeGreaterThanOrEqual(paneBox.y);
    expect(box.y + box.height).toBeLessThanOrEqual(paneBox.y + paneBox.height);
  }
  expect(await boxOf(list)).toEqual(menu);
  // The last one takes the pointer where it stands.
  await orders.last().click({trial: true});
});

test('the menu’s layout holds as its panels open: one search line, title inset, option spacing, round boxes, and a value of ordinary length shown whole', async ({
  page,
}) => {
  await mockLedger(page, history());
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/transactions');
  await page.getByTestId('bank-transaction-filters-trigger').click();
  const list = page.getByTestId('bank-transaction-filters-list');
  const pane = page.getByTestId('bank-transaction-filters-pane');
  await animationsSettled(page.getByTestId('bank-transaction-filters'));
  // The menu opens with the caret in its search box, drawn as the search line of every panel and pop-up.
  const filterSearch = list.getByRole('searchbox', {name: 'Search filters'});
  await expect(filterSearch).toBeFocused();
  expect(await searchLine(filterSearch)).toEqual(SEARCH_LINE);

  await openTransactionFilter(page, 'Categories');
  expect(await searchLine(pane.getByPlaceholder('Search categories…'))).toEqual(SEARCH_LINE);
  // The title sits as far from its panel's top as from its side, at the inset of the menu's first heading.
  const textLeft = (heading: Locator) =>
    heading.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return range.getBoundingClientRect().left;
    });
  const title = pane.getByRole('heading', {level: 2});
  const [listBox, paneBox] = await Promise.all([boxOf(list), boxOf(pane)]);
  const titleInset = (await textLeft(title)) - paneBox.x;
  expect(titleInset).toBe((await textLeft(list.getByRole('heading').first())) - listBox.x);
  expect(Math.abs((await boxOf(title)).y - paneBox.y - titleInset)).toBeLessThanOrEqual(2);
  const options = pane.getByRole('option');
  const [first, second, third] = await Promise.all(
    [0, 1, 2].map((index) => boxOf(options.nth(index))),
  );
  expect(second.y - first.y).toBe(third.y - second.y);
  // A box for a choice among several is a circle.
  expect(await isRound(options.first().locator('[data-state]').first())).toBe(true);

  await openTransactionFilter(page, 'Category source');
  await pane.getByRole('option', {name: 'From your history', exact: true}).click();
  const source = list.getByRole('button', {name: /^Category source/});
  await expect(source).toHaveText('Category sourceFrom your history');
  expect(
    await source
      .getByText('From your history')
      .evaluate((element) => element.scrollWidth <= element.clientWidth),
  ).toBe(true);

  // Under Custom, the calendar's month and year are the app's own selects, and its weeks start on Monday.
  await openTransactionFilter(page, 'Date');
  await pane.getByRole('radio', {name: 'Custom', exact: true}).click();
  await expect(pane.locator('select')).toHaveCount(0);
  await pane.getByRole('combobox', {name: 'Month', exact: true}).click();
  // A month of six weeks.
  await page.getByRole('option', {name: 'August', exact: true}).click();
  await expect(pane.getByRole('grid').getByRole('row')).toHaveCount(7);
  await expect(pane.getByRole('columnheader').first()).toHaveText('Mo');
});

test('with more than eight bank accounts, their panel narrows them from a search box', async ({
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
  const panel = await openTransactionFilter(page, 'Bank accounts');
  await expect(panel.getByRole('option')).toHaveCount(9);
  await panel.getByPlaceholder('Search bank accounts…').fill('account 7');
  await expect(panel.getByRole('option')).toHaveText(['Example account 7Mock ASPSP·EUR']);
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

test('a merchant chosen in the menu is named on its row and its chip before its own lookup answers, and one set by a link once it has', async ({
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
  const chips = page.getByRole('list', {name: 'Filters in force'}).locator('li[title]');
  try {
    const panel = await openTransactionFilter(page, 'Merchant');
    await panel.getByRole('option', {name: 'Example Bakery', exact: true}).click();
    await expect.poll(() => lookups.length).toBe(1);
    await expect(chips).toHaveText(['Example Bakery']);
    await expect(panel.getByRole('button', {name: /^Merchant/})).toHaveText(
      'MerchantExample Bakery',
    );
    lookups.shift()!();
    await page.keyboard.press('Escape');

    // A link names only the merchant's id.
    await page.goto(`/transactions?merchantGroup=${merchants[1].id}`);
    await expect.poll(() => lookups.length).toBe(1);
    await expect(chips).toHaveText(['One merchant']);
    lookups.shift()!();
    await expect(chips).toHaveText(['Example Bookshop']);
  } finally {
    for (const release of lookups) release();
  }
});

test('a merchant set by a link is listed once and ticked in its panel, also when the list leaves it out, and unticking it removes the filter', async ({
  page,
}) => {
  await mockLedger(page, history());
  const listed = [merchantGroup('c', 'Example Bakery'), merchantGroup('d', 'Example Bookshop')];
  // Never paid, so the server's list, most spent first, is cut before it.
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
  const ticked = panel.locator('[role="option"][data-checked]');
  try {
    await expect(panel.getByText('Loading merchants…')).toBeVisible();
  } finally {
    answer();
  }
  await expect(options).toHaveText(['Example Payer', 'Example Bakery', 'Example Bookshop']);
  await expect(ticked).toHaveText(['Example Payer']);

  const search = panel.getByPlaceholder('Search merchants…');
  await search.fill('bak');
  await expect(options).toHaveText(['Example Bakery']);
  await search.fill('');
  await expect(ticked).toHaveText(['Example Payer']);
  await ticked.click();
  await expect(page).not.toHaveURL(/merchantGroup/);
  await expect(page.getByRole('list', {name: 'Filters in force'})).toHaveCount(0);
  await expect(ticked).toHaveCount(0);

  await page.goto(`/transactions?merchantGroup=${listed[1].id}`);
  await openTransactionFilter(page, 'Merchant');
  await expect(options).toHaveText(['Example Bakery', 'Example Bookshop']);
  await expect(ticked).toHaveText(['Example Bookshop']);
});

test.describe('on a scaled display', () => {
  // There a pop-up that is placed again lands a fraction of a pixel off.
  test.use({deviceScaleFactor: 1.25});

  for (const width of [1440, 768]) {
    test(`at ${width}px a filter's panel opens beside the menu without moving it, no taller than the menu, its options scrolling inside`, async ({
      page,
    }) => {
      await mockLedger(page, history(), {accounts: 'several'});
      await page.setViewportSize({width, height: 900});
      await page.goto('/transactions');
      await page.getByTestId('bank-transaction-filters-trigger').click();
      await animationsSettled(page.getByTestId('bank-transaction-filters'));
      const list = page.getByTestId('bank-transaction-filters-list');
      const pane = page.getByTestId('bank-transaction-filters-pane');
      const viewport = pane.locator('[data-radix-scroll-area-viewport]');
      const edges = (locator: Locator) =>
        locator.evaluate((element) => {
          const {left, right, top, bottom} = element.getBoundingClientRect();
          return {left, right, top, bottom};
        });
      const menu = await edges(list);

      for (const filter of ['Categories', 'Cash flow', 'Date']) {
        await openTransactionFilter(page, filter);
        expect(await edges(list), `${filter}: the menu stays put`).toEqual(menu);
        const box = await edges(pane);
        expect(box.right, `${filter}: beside the menu`).toBeLessThan(menu.left);
        expect(box.left, `${filter}: on screen`).toBeGreaterThanOrEqual(0);
        expect(box.top).toBe(menu.top);
        expect(box.bottom, `${filter}: no taller than the menu`).toBeLessThanOrEqual(menu.bottom);
      }
      // The categories outgrow the menu, so they scroll inside their panel.
      await openTransactionFilter(page, 'Categories');
      expect(
        await viewport.evaluate((element) => element.scrollHeight > element.clientHeight),
      ).toBe(true);

      // With Custom chosen the calendar is reached by scrolling inside the panel, which keeps to the menu's height.
      await openTransactionFilter(page, 'Date');
      await pane.getByRole('radio', {name: 'Custom', exact: true}).click();
      const day = pane.getByRole('gridcell', {name: '5', exact: true}).first();
      await pane.getByRole('radiogroup').hover();
      await page.mouse.wheel(0, -2000);
      await expect.poll(() => viewport.evaluate((element) => element.scrollTop)).toBe(0);
      await wheelIntoView(page, day);
      expect((await edges(pane)).bottom).toBeLessThanOrEqual(menu.bottom);
      expect(await edges(list)).toEqual(menu);
      const dayBox = await edges(day);
      expect(dayBox.top).toBeGreaterThanOrEqual(menu.top);
      expect(dayBox.bottom).toBeLessThanOrEqual(menu.bottom);
      await day.click();
      await expect(page).toHaveURL(/[?&]date=/);
    });
  }
});

test('shows every filter in force as a removable chip, Home drills included, and Clear removes them', async ({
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

  const chips = page.getByRole('list', {name: 'Filters in force'}).locator('li[title]');
  // The search has its own box, so it is no chip.
  await expect(chips).toHaveText([
    'Uncategorized',
    '3 Oct 2026 – 20 Oct 2026',
    'Groceries +2',
    'Included in EUR totals',
    'Categorization failed',
    'One recurring payment',
    'One merchant',
    'Example Employer',
  ]);
  // The button counts the filters its menu lists, so not the ones only a link sets.
  await expect(
    page.getByRole('button', {name: 'Filter and sort, 3 on', exact: true}),
  ).toBeVisible();
  // Each chip leads with its filter's icon. A filter only a link sets has no panel, so only its × is a button.
  for (const chip of await chips.all())
    await expect(chip.locator('svg:not(.lucide-x)')).toHaveCount(1);
  await expect(
    chips.filter({has: page.getByRole('button', {name: /^Change filter: /})}),
  ).toHaveText(['3 Oct 2026 – 20 Oct 2026', 'Groceries +2', 'One merchant']);
  for (const chip of await chips
    .filter({hasText: /^(Uncategorized|Included|Categorization failed|One rec|Example Emp)/})
    .all())
    await expect(chip.getByRole('button')).toHaveAccessibleName(/^Remove filter: /);
  await page.getByRole('button', {name: 'Remove filter: One merchant'}).click();
  await expect(page).not.toHaveURL(/merchantGroup/);
  await expect.poll(() => last(requests.list)?.has('filter[merchantGroup]')).toBe(false);
  expect(last(requests.list)?.get('filter[incomeSource]')).toBe('Example Employer');
  await expect(chips).toHaveCount(7);

  await page.setViewportSize({width: 390, height: 844});
  await expect(chips).toHaveCount(7);
  await expectNoHorizontalOverflow(page);
  await page.getByRole('button', {name: 'Clear', exact: true}).click();
  await expect(chips).toHaveCount(0);
  await expect(page).toHaveURL(/search=Example/);
  await expect(page).not.toHaveURL(/[?&](date|categories|baseAmount|incomeSource|uncategorized)=/);
  await expect(page.getByRole('button', {name: 'Clear', exact: true})).toHaveCount(0);

  // An older link names the payer by its merchant key.
  await page.goto(
    `/transactions?${new URLSearchParams({incomeSource: 'INCOME:example employer'})}`,
  );
  await expect(chips).toHaveText(['example employer']);
});

test('on a phone, a row opens in a drawer a reload keeps, and the uncategorized rows are categorized one by one with a way back', async ({
  page,
}) => {
  // The failed row has the same payee as the first one the AI could not place.
  const rows = history();
  rows[4] = {...rows[4], displayDescription: rows[1].displayDescription};
  const requests = await mockLedger(page, rows);
  await page.setViewportSize({width: 390, height: 844});
  await storeTheme(page, 'light');
  await page.goto('/transactions');
  await expectTheme(page, 'light');
  await expect(listRows(page)).toHaveCount(50);
  const strip = page.getByTestId('bank-transactions-summary-strip');
  await expect.poll(() => textOf(strip)).toBe('All dates 120 transactions Net -€1,165.00');
  await expect(page.getByRole('complementary')).toHaveCount(0);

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
  await expect(strip).toHaveCount(0);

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
  // Every category is a row, a payment's everyday ones first; never the AI's own answer for a row it could not place.
  const categories = walk.getByRole('group', {name: 'Categories'});
  await expect(categories.getByRole('listitem')).toHaveCount(
    BANK_TRANSACTION_CATEGORIES.length - 1,
  );
  await expect(categories.getByRole('listitem').first()).toHaveText('Housing and utilities');
  await expect(categories.getByRole('button', {name: 'Uncategorized'})).toHaveCount(0);
  // The AI suggested nothing for this row, so no group stands above the categories.
  await expect(categories.getByRole('list', {name: 'Suggested'})).toHaveCount(0);
  const search = walk.getByRole('searchbox', {name: 'Search categories'});
  await expect(search).not.toBeFocused();
  await search.fill('tax');
  await expect(categories.getByRole('listitem')).toHaveText(['Taxes and government']);
  await search.fill('');
  await expect(walk.getByRole('button', {name: 'Previous'})).toBeDisabled();
  // Skipped for now; sorting its payee's other row below settles it too.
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
  // The step shows in place of the categories, under the transaction; Cancel and Escape go back with nothing saved.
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
  // 150 rows to check: 99 from one payee, then a payee of its own, then 50 from another payee.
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
  // The rows after the first hundred load once the walk reaches them; a failed load waits for Try again.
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

test('a later page that fails keeps the loaded rows and tries that page again', async ({page}) => {
  await mockLedger(page, history());
  const later = await failLaterPages(page, '**/bank-transactions?**', (params) => {
    const index = params.get('pagination[pageIndex]');
    return index && index !== '0' ? index : null;
  });
  await page.goto('/transactions');
  await expectFailedPageRetried(page.locator('main'), listRows(page), later, {
    loaded: 50,
    after: 100,
  });
});

for (const viewport of [
  {width: 320, height: 568},
  {width: 1440, height: 900},
]) {
  test(`Categorize keeps a worst-case transaction, its suggestions and its other payments in reach at ${viewport.width}px, at 150% text too`, async ({
    page,
  }) => {
    // Long and unbreakable names, an eight-digit amount, a long account name and bank text, the three longest
    // category names as suggestions, and five other payments of the same payee.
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
    // Nothing the walk shows runs past its own edges.
    const runsPast = () =>
      walk.evaluate((root) => {
        const bounds = root.getBoundingClientRect();
        return (
          Array.from(root.querySelectorAll<HTMLElement>('*'))
            // The progress bar slides its fill in from outside its own clipped track.
            .filter(
              (element) =>
                element.offsetParent !== null && !element.closest('.sr-only, [role=progressbar]'),
            )
            .filter((element) => {
              const box = element.getBoundingClientRect();
              return box.left < bounds.left - 1 || box.right > bounds.right + 1;
            })
            .map((element) => element.textContent.slice(0, 40))
        );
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
        // A third row, left out of totals, is in no amount.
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
        // The other payee's latest payment has no rate yet, so its payments are in no total.
        paid: id === WORST_MERCHANT ? '123456789.01' : '0.00',
        refunded: '0.00',
        // Still converting, the payments are in no total yet, though they are still payments.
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
    // Forty characters, the longest a tag's name gets, without a space to break at.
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
  // Without the totals it is unknown whether the months were paid or received, so none are drawn.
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
    // December's window: November now complete, December just begun.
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
    // The open tab's day timer turns to 1 December; November's months never stand under the new month.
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
    // Under a finger alone nothing is marked, so a scroll leaves no stray highlight.
    await expect.poll(() => rowTint(marked)).toBe('none');
    await search.focus();
    await expect(marked).toHaveCSS('outline-style', 'none');
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => rowTint(marked)).toBe('hover');
    await expect(marked).toHaveCSS('outline-style', 'solid');
  });
  test('beside the rail on the uncategorized rows, with 99+ of them, the header keeps one line with the search as a button', async ({
    page,
  }) => {
    const {uncategorizedSearch, toolbarLayout, openRail} = await everyFilterInForce(page);
    await page.route('**/bank-transactions/review-counts', (route) =>
      fulfillJson(route, {...EMPTY_REVIEW_COUNTS, needsReview: 120, uncategorized: 120}),
    );
    await page.goto(`/transactions?${uncategorizedSearch}`);
    await expect(transactionsUncategorized(page, 120)).toContainText('99+');
    await expect(page.getByRole('button', {name: 'Categorize', exact: true})).toBeVisible();
    await openRail();
    expect(await toolbarLayout()).toMatchObject({height: 48, rows: 1, fits: true});
    await expect(page.getByRole('searchbox', {name: 'Search transactions'})).toBeHidden();
    await expect(
      page.getByRole('button', {name: 'Search: Aleksandra Wiśniewska-Kowalczyk Interior Design'}),
    ).toBeVisible();
  });
  test('beside the rail, a six-figure uncategorized count stays whole by the title on one line', async ({
    page,
  }) => {
    const {search, toolbar, toolbarLayout, openRail} = await everyFilterInForce(page);
    await page.route('**/bank-transactions/review-counts', (route) =>
      fulfillJson(route, {...EMPTY_REVIEW_COUNTS, uncategorized: 128400}),
    );
    await page.goto(`/transactions?${search}`);
    await expect(toolbar.getByRole('button', {name: '128,400 uncategorized'})).toBeVisible();
    await openRail();
    expect(await toolbarLayout()).toMatchObject({height: 48, rows: 1, fits: true});
    expect(
      await toolbar
        .getByRole('heading', {level: 1})
        .evaluate((element) => element.scrollWidth <= element.clientWidth),
    ).toBe(true);
  });
});

test('on a phone, a six-figure uncategorized count reads 99+ by the whole title, and leads the line under the header at 320px', async ({
  page,
}) => {
  await mockLedger(page, history());
  await page.route('**/bank-transactions/review-counts', (route) =>
    fulfillJson(route, {...EMPTY_REVIEW_COUNTS, uncategorized: 128400}),
  );
  await page.setViewportSize({width: 360, height: 700});
  await page.goto('/transactions');
  const toolbar = page.getByTestId('transactions-toolbar');
  await expect(toolbar.getByRole('button', {name: '128,400 uncategorized'})).toHaveText('99+', {
    useInnerText: true,
  });
  expect(
    await toolbar
      .getByRole('heading', {level: 1})
      .evaluate((element) => element.scrollWidth <= element.clientWidth),
  ).toBe(true);
  await expectNoHorizontalOverflow(page);

  await page.setViewportSize({width: 320, height: 700});
  await expect(toolbar.getByRole('button', {name: '128,400 uncategorized'})).toBeHidden();
  const chip = page.getByRole('button', {name: '128,400 uncategorized'}).locator('visible=true');
  const [chipBox, header] = await Promise.all([
    boxOf(chip),
    boxOf(page.getByTestId('transactions-toolbar')),
  ]);
  expect(chipBox.y).toBeGreaterThanOrEqual(header.y + header.height);
  expect(await chip.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await expectNoHorizontalOverflow(page);
});

for (const width of [320, 1440]) {
  test(`fits the waiting note and keeps a row’s Waiting label at 150% text at ${width}px`, async ({
    page,
  }) => {
    // At 150% text a 320px row has no room for a seven-figure amount or the Hidden account mark beside its name, so
    // the Waiting row is an everyday one.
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
    // The sidebar's width is in rem and eases to its larger size, narrowing the ledger past the width where a row's
    // category moves from the Category column to the line under its name.
    await animationsSettled(page.locator('body'));
    const note = page.getByTestId('waiting-note');
    await expect(note).toContainText(
      '52,840 transactions are over the AI limit and will be categorized from 28 Oct 2027. You can choose their categories yourself now. AI allowance',
    );
    const line = listRows(page)
      .nth(3)
      .locator(
        '[data-testid="ledger-row-meta"]:visible, [data-testid="ledger-row-category"]:visible',
      );
    await expect(line).toContainText('Housing and utilities · Waiting');
    const label = line.getByTestId('ledger-row-waiting');
    const [lineBox, labelBox, main, noteBox] = await Promise.all([
      boxOf(line),
      boxOf(label),
      boxOf(page.locator('main')),
      boxOf(note),
    ]);
    expect(labelBox.y + labelBox.height, 'Waiting on its line').toBeLessThanOrEqual(
      lineBox.y + lineBox.height + 1,
    );
    if (width === 1440)
      expect(labelBox.x + labelBox.width, 'Waiting inside its line').toBeLessThanOrEqual(
        lineBox.x + lineBox.width + 1,
      );
    // At 320px and 150% text the page header is wider than the screen and a row's second line keeps under 80px: the
    // category gives way before Waiting does.
    else
      expect(
        await line
          .getByTestId('ledger-row-meta-category')
          .locator('span')
          .first()
          .evaluate((name) => name.getBoundingClientRect().width),
      ).toBe(0);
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
      noteBox.x + noteBox.width - 16,
    );
    if (width === 1440)
      expect(
        Math.abs(close.y + close.height / 2 - (show.y + show.height / 2)),
        'Close beside Show',
      ).toBeLessThanOrEqual(1);
    else expect(close.y - noteBox.y, 'Close in the top corner').toBeLessThanOrEqual(4);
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
  // At 1440px the list beside the rail is wide enough for its columns.
  await page.setViewportSize({width: 1440, height: 900});
  const lefts: number[] = [];
  for (const accounts of ['one', 'several'] as const) {
    // Later routes win, so each pass answers with its own accounts.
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
    for (const testId of ['ledger-row-category', 'ledger-row-amount']) {
      const xs = await Promise.all(
        (await listRows(page).all()).map(async (row) =>
          Math.round((await boxOf(row.getByTestId(testId))).x),
        ),
      );
      expect(new Set(xs).size, `${testId} column with ${accounts} accounts`).toBe(1);
    }
    for (const row of await listRows(page).all()) {
      const [cell, name] = await Promise.all([
        boxOf(row.getByTestId('ledger-row-category')),
        boxOf(row.getByTestId('ledger-row-category').locator('span').last()),
      ]);
      expect(name.x + name.width).toBeLessThanOrEqual(cell.x + cell.width + 1);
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
      // The first load has more rows than the window shows, as the list while it loads has.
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
      // At 1440px the months wait until the first details have shown their room kept for them.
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
      // A held request is let go even when an assertion fails first.
      try {
        const leftOutHeights: number[] = [];
        let outflowBar = '';
        // The placeholder rows fill a window taller than any one list page of them needs.
        await page.setViewportSize({width, height: 2160});
        await page.goto('/transactions');
        await expectTheme(page, theme);
        const placeholders = page.locator('[aria-busy="true"] li');
        await expect(placeholders.first()).toBeVisible();
        await expect(page.getByRole('heading', {name: 'No transactions yet'})).toHaveCount(0);
        // The first row, its columns, the first day's heading and the summary line, as the window places them.
        const layoutOf = (list: Locator) =>
          list.evaluate((root, wide) => {
            const left = (element: Element) => Math.round(element.getBoundingClientRect().left);
            const first = root.querySelector('li')!;
            const [, category, account, amount] = Array.from(first.lastElementChild!.children);
            const heading = root.querySelector('ul')!.previousElementSibling!;
            const headingBox = heading.getBoundingClientRect();
            const footer = document
              .querySelector('[data-testid="transactions-totals-footer"]')!
              .getBoundingClientRect();
            return {
              row: first.getBoundingClientRect().height,
              tile: first
                .querySelector('[data-testid="merchant-logo-tile"], .rounded-full')!
                .getBoundingClientRect().width,
              columns: wide ? [left(category), left(account), left(amount)] : null,
              heading: headingBox.height,
              dayTotalFromRight: Math.round(
                headingBox.right - heading.children[1].getBoundingClientRect().right,
              ),
              summary: {top: Math.round(footer.top), height: Math.round(footer.height)},
            };
          }, width === 1440);
        const skeleton = page.locator('[aria-busy="true"]');
        expect(
          await skeleton.evaluate((root) => ({
            rowsReachSummary:
              Math.max(
                ...Array.from(root.querySelectorAll('li'), (item) =>
                  Math.round(item.getBoundingClientRect().bottom),
                ),
              ) >=
              Math.round(
                document
                  .querySelector('[data-testid="transactions-totals-footer"]')!
                  .getBoundingClientRect().top,
              ),
            pageScrolls: [document.documentElement, root.closest('[data-page-scroller]')!].some(
              (scroller) => scroller.scrollHeight > scroller.clientHeight,
            ),
          })),
          `${width}px placeholder in a tall window`,
        ).toEqual({rowsReachSummary: true, pageScrolls: false});
        await page.setViewportSize({width, height: 900});
        if (width === 1440)
          // Each column of the wide row holds a bar, the account's once the accounts are known to be several.
          await expect
            .poll(() =>
              placeholders
                .first()
                .evaluate((item) =>
                  Array.from(item.lastElementChild!.children, (cell) =>
                    Boolean(cell.firstElementChild?.getBoundingClientRect().width),
                  ),
                ),
            )
            .toEqual([true, true, true, true]);
        const placeholder = await layoutOf(skeleton);
        releaseList();
        await expect(listRows(page)).toHaveCount(34);
        await expect(ledger(page).getByTestId('ledger-day-total')).toHaveCount(2);
        await expect(summaryLine(page)).toBeVisible();
        // While the list loads, each part of the placeholder is where the loaded part takes its place.
        expect(placeholder, `${width}px placeholder`).toEqual(await layoutOf(ledger(page)));
        rows.length = 4;
        await page.goto('/transactions');
        await expect(listRows(page)).toHaveCount(4);
        await expect(page.getByTestId('waiting-note')).toContainText(
          '52,840 transactions are over the AI limit and will be categorized from 28 Oct 2027. You can choose their categories yourself now. AI allowance',
        );
        await expect(ledger(page).getByTestId('ledger-day-total')).toHaveText([
          'Day total -€12,345,678.90 · +€98,765,432.10',
          'Day total -€13,343,210.06',
        ]);
        await expect
          .poll(() => textOf(summaryLine(page)))
          .toContain(
            width === 1440 ? 'Spent €25,688,888.96' : '4 transactions Net +€73,076,543.14',
          );
        if (width < 1440) {
          // On a phone a row's second line is its category, with several accounts too.
          await expect(listRows(page).getByTestId('ledger-row-meta')).toHaveText([
            'Groceries · Waiting',
            'Categorizing…',
            'Uncategorized',
            'Housing and utilities',
          ]);
          // The category stays whole unless it alone is wider than the line.
          const metas = await listRows(page)
            .getByTestId('ledger-row-meta')
            .evaluateAll((lines) =>
              lines.map((line) => {
                const category = line.querySelector('[data-testid="ledger-row-meta-category"]')!;
                const lineBox = line.getBoundingClientRect();
                // A category alone wider than the line fills it and is cut short; any other cut is a fault.
                const categoryBox = category.getBoundingClientRect();
                const fillsLine = Math.abs(categoryBox.right - lineBox.right) < 1;
                // The line clips what passes its edges, so text taller than the line loses its descenders.
                const overflowsLine =
                  categoryBox.top < lineBox.top - 0.5 || categoryBox.bottom > lineBox.bottom + 0.5;
                return (
                  (Array.from(category.children).some(
                    (part) => part.scrollWidth > part.clientWidth,
                  ) &&
                    !fillsLine) ||
                  overflowsLine
                );
              }),
            );
          expect(
            metas.filter((categoryCut) => categoryCut),
            `${width}px categories cut`,
          ).toEqual([]);
          // Sorted by amount, each row's date leads its second line; the category stays on that line, cut short when
          // the date leaves too little room, rather than drop off it.
          await page.goto(
            `/transactions?sort=${encodeURIComponent('{"by":"amount","order":"desc"}')}`,
          );
          await expect(listRows(page)).toHaveCount(4);
          const dated = await listRows(page)
            .getByTestId('ledger-row-meta')
            .evaluateAll((lines) =>
              lines.map((line) => {
                const category = line.querySelector('[data-testid="ledger-row-meta-category"]')!;
                return (
                  Math.abs(
                    category.getBoundingClientRect().top - line.getBoundingClientRect().top,
                  ) < 1
                );
              }),
            );
          expect(dated, `${width}px categories beside the date`).toEqual(Array(4).fill(true));
          await page.goto('/transactions');
          await expect(listRows(page)).toHaveCount(4);
        }
        const sizes = await listRows(page).evaluateAll((rows) =>
          rows.map((candidate) => ({
            row: Math.round(
              candidate.querySelector('button:not([role="checkbox"])')!.getBoundingClientRect()
                .height,
            ),
            tile: Math.round(
              candidate.querySelector('[data-testid="merchant-logo-tile"]')!.getBoundingClientRect()
                .width,
            ),
            amountFits: (() => {
              const amount = candidate.querySelector('[data-testid="ledger-row-amount"]')!;
              const box = candidate.getBoundingClientRect();
              const amountBox = amount.getBoundingClientRect();
              return (
                amount.scrollWidth <= amount.clientWidth + 1 && amountBox.right <= box.right + 1
              );
            })(),
            // The note and tag marks stay on the name's line, inside the name's cell, with the name still showing.
            marksFit: (() => {
              const marks = candidate.querySelector('[data-testid="ledger-row-marks"]');
              if (!marks) return true;
              const line = marks.parentElement!;
              const name = line.firstElementChild!.getBoundingClientRect();
              const cell = line.parentElement!.getBoundingClientRect();
              const row = candidate.getBoundingClientRect();
              return (
                [marks, ...marks.querySelectorAll('*')].every((mark) => {
                  const box = mark.getBoundingClientRect();
                  return (
                    box.right <= cell.right + 1 && box.right <= row.right && box.left >= name.right
                  );
                }) && name.width > 8
              );
            })(),
          })),
        );
        expect(sizes, `${width}px`).toEqual(
          Array(4).fill(
            width === 1440
              ? {row: 44, tile: 24, amountFits: true, marksFit: true}
              : {row: 60, tile: 36, amountFits: true, marksFit: true},
          ),
        );
        const leftOutRow = listRows(page).nth(2);
        const [amountBox, markerBox] = await Promise.all([
          boxOf(leftOutRow.getByTestId('ledger-row-amount')),
          boxOf(leftOutRow.getByTestId('ledger-row-left-out')),
        ]);
        await expect(leftOutRow.getByTestId('ledger-row-left-out')).toHaveText('Left out');
        expect(markerBox.y, `${width}px marker under the amount`).toBeGreaterThanOrEqual(
          amountBox.y + amountBox.height - 1,
        );
        expect(
          Math.abs(markerBox.x + markerBox.width - amountBox.x - amountBox.width),
        ).toBeLessThan(1);
        expect(markerBox.width).toBeLessThan(amountBox.width / 2);
        if (width < 1440) {
          const [meta, metaCategory] = await Promise.all([
            boxOf(leftOutRow.getByTestId('ledger-row-meta')),
            boxOf(leftOutRow.getByTestId('ledger-row-meta-category')),
          ]);
          expect(Math.abs(metaCategory.y - meta.y), `${width}px left-out category`).toBeLessThan(1);
        }
        await expect(listRows(page).first()).toContainText('-€12,345,678.90');
        await expect(listRows(page).nth(2)).toContainText('-CHF 12,345,678.90');
        await expect(listRows(page).nth(2).getByText('Uncategorized').first()).toBeAttached();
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
          // The amount leads; the name under it keeps to two lines however long it is.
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
          // The click that opened the row can leave the pointer over a field.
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
            // Until its months arrive their room is kept, so nothing under them moves.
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
            // September's bar is a sliver beside November's, so the pointer goes to its column's middle.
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
            // While a payment has no rate yet, the bars count payments: the refunded month's one payment stands as tall as
            // this month's.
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
            // A desktop control's height; a phone's touch target.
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
            return (
              [...root.querySelectorAll('*')]
                // A screen reader's table is clipped to nothing, whatever its cells' boxes say.
                .filter((node) => !node.closest('.sr-only'))
                .filter((node) => node.getBoundingClientRect().right > edge + 1)
                .map((node) => node.textContent?.slice(0, 40))
            );
          });
          expect(spill, `${figure} at ${width}px`).toEqual([]);
          // Scrolled to the end: the rail's Close stays in its corner, square on the panel's own fill; the sheet's
          // scrolled away with the summary, since the sheet also swipes closed.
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
                await inspector.evaluate(
                  (element) => getComputedStyle(element.closest('aside')!).backgroundColor,
                ),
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
          // The last row's account is hidden from totals; its switch is the same one line.
          const leftOut = inspector.getByTestId('left-out-setting');
          await expect(leftOut).toHaveText('Leave out of totals');
          leftOutHeights.push((await boxOf(leftOut)).height);
          await expectNoHorizontalOverflow(page);
          // Last, as switching the text size back redraws the charts.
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
          // More › Select puts each row's checkbox in its tile's place.
          await page.getByRole('button', {name: 'More', exact: true}).click();
          await page.getByRole('menuitem', {name: 'Select'}).click();
          await expect(summary).toHaveText('Select transactions');
          const [box, tile] = await Promise.all([
            boxOf(firstRow.getByRole('checkbox')),
            boxOf(firstRow.getByTestId('merchant-logo-tile')),
          ]);
          expect(Math.round(tile.x), `tile at ${width}px`).toBe(16);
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
        // The two euro rows; the left-out row and the hidden account's row count in no total.
        await expect(summary).toHaveText('4 selected · €86,419,753.20');
        await animationsSettled(bar);
        const [barBox, mainBox] = await Promise.all([boxOf(bar), boxOf(page.locator('main'))]);
        expect(barBox.x, `dock at ${width}px`).toBeGreaterThanOrEqual(mainBox.x);
        expect(barBox.x + barBox.width).toBeLessThanOrEqual(mainBox.x + mainBox.width + 1);
        // The dock is part of the page's content, like the totals it stands in for.
        const [barColor, pageColor] = await Promise.all([
          bar.evaluate((element) => getComputedStyle(element).backgroundColor),
          page
            .locator('[data-app-shell]')
            .evaluate((element) => getComputedStyle(element).backgroundColor),
        ]);
        expect(barColor, `dock colour in ${theme}`).toBe(pageColor);
        // Every control sits inside it; on a phone it spans the screen and the line over the list holds the count,
        // the next wider selection and Done on one line.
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
          // The sheet's search box waits for a tap, so no keyboard covers the list as it opens.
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
          // The question takes the category list's place in the pop-up over Category, clear of the dock and the
          // window's top.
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
          // Opened again, the sheet starts with an empty search box, whether a pick or Escape closed it.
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
  // The mock's date, category and amount filters would leave no uncategorized row.
  const uncategorizedSearch = new URLSearchParams(search);
  for (const key of ['date', 'categories', 'baseAmount']) uncategorizedSearch.delete(key);
  uncategorizedSearch.set('uncategorized', 'true');
  const chipList = page.getByRole('list', {name: 'Filters in force'});
  const chips = chipList.locator('li[title]');
  const toolbar = page.getByTestId('transactions-toolbar');
  const footer = page.getByTestId('transactions-totals-footer');
  const october = page
    .getByRole('region', {name: 'Thursday 1 October', exact: true})
    .getByTestId('ledger-day-label');
  const rail = page.getByRole('complementary', {name: 'Transaction details'});
  const toolbarLayout = async () => {
    const [bar, chipsBox, first, middles, fits] = await Promise.all([
      boxOf(toolbar),
      boxOf(chipList),
      boxOf(listRows(page).first()),
      // Only shown children: a control hidden at this width takes no row.
      toolbar.evaluate((element) =>
        [...element.children]
          .filter((child) => child.getClientRects().length > 0)
          .map((child) => {
            const box = child.getBoundingClientRect();
            return Math.round(box.top + box.height / 2);
          }),
      ),
      // Inside the header, whose icon buttons reach into its padding so their icons end where the amounts do, and each
      // label inside its button.
      toolbar.evaluate((element) => {
        const shown = [...element.children].filter((child) => child.getClientRects().length > 0);
        return (
          shown[shown.length - 1].getBoundingClientRect().right <=
            element.getBoundingClientRect().right + 0.5 &&
          [...element.querySelectorAll('button')].every(
            (button) => button.scrollWidth <= button.clientWidth,
          )
        );
      }),
    ]);
    return {
      top: bar.y,
      height: bar.height,
      rows: new Set(middles).size,
      fits,
      firstRow: Math.round(first.y),
      underChips: Math.round(first.y - chipsBox.y - chipsBox.height),
    };
  };
  const openRail = async () => {
    await listRows(page).first().getByRole('button').first().click();
    await expect
      .poll(async () => {
        const [list, railBox] = await Promise.all([boxOf(ledger(page)), boxOf(rail)]);
        return railBox.x >= list.x + list.width;
      })
      .toBe(true);
    await animationsSettled(rail);
    await animationsSettled(ledger(page));
  };
  /** Day labels pin at `above` and the totals end at `below`; the 48px header pins over the labels where it is sticky. */
  const expectPinned = async (above: number, below: number) => {
    const scroller = pageScroller(page);
    const box = await boxOf(scroller);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, 1500);
    await expect
      .poll(() => scroller.evaluate((element) => element.scrollTop))
      .toBeGreaterThan(1000);
    await expect.poll(async () => Math.round((await boxOf(october)).y)).toBe(Math.round(above));
    // On phones the header sits above the scroller instead of pinning in it.
    if ((await toolbar.evaluate((element) => getComputedStyle(element).position)) === 'sticky') {
      expect(Math.round((await boxOf(toolbar)).y)).toBe(Math.round(above - 48));
      await expect(toolbar).toHaveAttribute('data-stuck', 'true');
    }
    expect(Math.round((await boxOf(footer)).y + (await boxOf(footer)).height)).toBe(
      Math.round(below),
    );
    await scroller.evaluate((element) => element.scrollTo(0, element.scrollHeight));
    const atEnd = await boxOf(footer);
    expect(Math.round(atEnd.y + atEnd.height), 'the totals stay pinned at the end').toBe(
      Math.round(below),
    );
    const footerTop = atEnd.y;
    for (const end of [listRows(page).last(), page.getByRole('button', {name: 'Load more'})]) {
      const box = await boxOf(end);
      expect(box.y + box.height, 'the totals clear the end of the list').toBeLessThanOrEqual(
        footerTop,
      );
    }
    await scroller.evaluate((element) => element.scrollTo(0, 0));
  };
  return {
    search,
    uncategorizedSearch,
    chipList,
    chips,
    toolbar,
    footer,
    october,
    toolbarLayout,
    openRail,
    expectPinned,
  };
}

test('a window too short to spare the room pins no toolbar, day label or totals', async ({
  page,
}) => {
  const {search, chips, toolbar, footer, october} = await everyFilterInForce(page);
  await page.setViewportSize({width: 1440, height: 440});
  await page.goto(`/transactions?${search}`);
  await expect(chips).toHaveCount(10);
  const card = await contentBox(page);
  await pageScroller(page).evaluate(
    (scroller, by) => scroller.scrollBy(0, by),
    (await boxOf(october)).y - card.top + 200,
  );
  expect((await boxOf(toolbar)).y).toBeLessThan(card.top);
  expect((await boxOf(october)).y).not.toBe(card.top + 48);
  expect((await boxOf(footer)).y).toBeGreaterThan(card.bottom);
});

test('when the totals fail to load, the list shows without its totals footer', async ({page}) => {
  const {search, footer} = await everyFilterInForce(page);
  let failed = 0;
  await page.route('**/bank-transactions/totals?**', (route) => {
    failed += 1;
    return route.fulfill({status: 500});
  });
  await page.goto(`/transactions?${search}`);
  await expect(listRows(page).first()).toBeVisible();
  await expect(footer).toBeVisible();
  await expect(footer).toHaveCount(0, {timeout: 15_000});
  expect(failed).toBeGreaterThan(1);
  await expect(listRows(page).first()).toBeVisible();
});

const contentBox = (page: Page) =>
  pageScroller(page).evaluate((card) => {
    const top = card.getBoundingClientRect().top + card.clientTop;
    return {top, bottom: top + card.clientHeight};
  });

/** Media queries in rem follow the browser's default font size, which only the browser settings change. */
async function useDefaultFontSize(page: Page, px: number) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Page.setFontSizes', {fontSizes: {standard: px}});
}

test('with a larger default font, the phone header stays in reach over the scrolled list', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'The default font size is set through Chromium CDP.');
  const {search, chips, october} = await everyFilterInForce(page);
  await useDefaultFontSize(page, 24);
  await page.setViewportSize({width: 1100, height: 900});
  await page.goto(`/transactions?${search}`);
  await expect(chips).toHaveCount(10);
  const header = page.getByTestId('app-phone-header');
  await expect(header).toBeVisible();
  await pageScroller(page).evaluate(
    (scroller, by) => scroller.scrollBy(0, by),
    (await boxOf(october)).y + 200,
  );
  expect(Math.round((await boxOf(october)).y)).toBe(Math.round((await boxOf(header)).height));
  const more = await boxOf(header.getByRole('button', {name: 'More', exact: true}));
  await page.mouse.click(more.x + more.width / 2, more.y + more.height / 2);
  await expect(page.getByRole('menuitem', {name: 'Select'})).toBeVisible();
});

test('with a larger default font, an open transaction leaves the toolbar in reach', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'The default font size is set through Chromium CDP.');
  const {uncategorizedSearch} = await everyFilterInForce(page);
  await useDefaultFontSize(page, 24);
  await page.setViewportSize({width: 1200, height: 1000});
  await page.goto(`/transactions?${uncategorizedSearch}`);
  await expect(listRows(page)).toHaveCount(6);
  await listRows(page).first().getByRole('button').first().click();
  const details = page.getByTestId('bank-transaction-inspector');
  await expect(details).toBeVisible();
  await animationsSettled(details);
  const rail = page.getByRole('complementary', {name: 'Transaction details'});
  const menuBox = await boxOf(page.getByTestId('bank-transaction-filters-trigger'));
  expect(menuBox.x + menuBox.width, 'the menu clear of the open transaction').toBeLessThanOrEqual(
    (await rail.count()) > 0 ? (await boxOf(rail)).x : 1200,
  );
});

test('picks rows from their checkboxes, a range with Shift and every matching row from the dock, which shows their total and changes their category in a pop-up', async ({
  page,
}) => {
  const rows = history();
  // Dollars with an amount in euros, and pounds without one yet.
  rows[2] = {...rows[2], currency: 'USD', amount: '-10.00', amountInBaseCurrency: '-9.00'};
  rows[5] = {...rows[5], currency: 'GBP', amount: '-10.00', amountInBaseCurrency: null};
  rows[4] = {...rows[4], leftOutOfTotals: true};
  // A currency exchange, which no total counts.
  rows[1] = {...rows[1], cashFlowTreatment: 'INTERNAL', financialEventType: 'CURRENCY_EXCHANGE'};
  const requests = await mockLedger(page, rows);
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/transactions');
  await expect(listRows(page)).toHaveCount(50);
  const footer = page.getByTestId('transactions-totals-footer');
  const dock = page.getByRole('toolbar', {name: 'Selected transactions'});
  const summary = dock.getByTestId('selection-summary');
  const box = (index: number) => listRows(page).nth(index).getByRole('checkbox');
  const shown = (index: number) =>
    box(index).evaluate((element) => getComputedStyle(element.parentElement!).opacity);
  const tile = (index: number) => listRows(page).nth(index).getByTestId('merchant-logo-tile');

  // A row shows its tile until the pointer is over it; then its checkbox takes the tile's place.
  await page.mouse.move(0, 0);
  expect(await shown(0)).toBe('0');
  await expect(tile(0)).toBeVisible();
  await listRows(page).nth(0).hover();
  expect(await shown(0)).toBe('1');
  await expect(tile(0)).toBeHidden();
  expect(await isRound(box(0))).toBe(true);
  await expect(footer).toBeVisible();

  await box(0).click();
  await expect(box(0)).toBeChecked();
  await expect(summary).toHaveText('1 selected · -€10.00');
  await expect(footer).toHaveCount(0);
  // Picked rows keep their box when the pointer leaves; the others show their tile again.
  await page.mouse.move(0, 0);
  expect(await shown(0)).toBe('1');
  expect(await shown(1)).toBe('0');
  // Rows in two currencies add up in the reporting currency, without the currency exchange among them.
  await box(3).click({modifiers: ['Shift']});
  for (const index of [0, 1, 2, 3]) await expect(box(index)).toBeChecked();
  await expect(summary).toHaveText('4 selected · -€29.00');
  // A row with no amount in the reporting currency leaves no total to show.
  await box(5).click({modifiers: ['Shift']});
  await expect(summary).toHaveText('6 selected');
  await box(5).click();
  // A row left out of totals is picked without adding to this one.
  await expect(summary).toHaveText('5 selected · -€29.00');
  await box(4).click();
  await expect(summary).toHaveText('4 selected · -€29.00');

  // The question about the picked category opens over Category, and saving it ends the selection.
  await dock.getByRole('button', {name: 'Category'}).click();
  await page.getByRole('option', {name: 'Housing and utilities'}).click();
  const popup = page.getByRole('dialog', {name: 'Change category'});
  await expect(popup.getByRole('heading')).toHaveText('Change 4 to Housing and utilities?');
  await popup.getByRole('button', {name: 'Change 4'}).click();
  await expect(dock).toHaveCount(0);
  await expect(footer).toBeVisible();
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

  // The dock offers the next wider selection: every row shown, then every matching row, whose amounts aren't all
  // loaded, so no total shows.
  await listRows(page).nth(1).hover();
  await box(1).click();
  await dock.getByRole('button', {name: 'Select 50 shown'}).click();
  await expect(summary).toHaveText('50 selected');
  await expect(box(49)).toBeChecked();
  // A row lying behind the dock scrolls clear of it when the keyboard reaches it. A row out of view proves nothing:
  // Chromium centres one it has to scroll to.
  const reached = listRows(page).nth(49).locator('button:not([role="checkbox"])');
  await pageScroller(page).evaluate(
    (scroller, bottom) => scroller.scrollBy(0, bottom),
    (await boxOf(reached)).y + (await boxOf(reached)).height - (await contentBox(page)).bottom,
  );
  expect((await boxOf(reached)).y).toBeGreaterThanOrEqual((await boxOf(dock)).y);
  await reached.focus();
  const [reachedBox, dockBox] = await Promise.all([boxOf(reached), boxOf(dock)]);
  expect(reachedBox.y + reachedBox.height).toBeLessThanOrEqual(dockBox.y + 1);
  await dock.getByRole('button', {name: 'Select all 120'}).click();
  await expect(summary).toHaveText('All 120 selected');
  await expect(dock.getByRole('button', {name: /^Select /})).toHaveCount(0);
  // Dropping one row goes back to the rows shown.
  await box(0).click();
  await expect(summary).toHaveText('49 selected');

  // Escape closes an open menu first, then clears the selection.
  await dock.getByRole('button', {name: 'Category'}).click();
  await expect(page.locator('[data-radix-popper-content-wrapper]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-radix-popper-content-wrapper]')).toHaveCount(0);
  await expect(summary).toHaveText('49 selected');
  // Pressed in the search field, it leaves the selection alone.
  await page.getByRole('searchbox', {name: 'Search transactions'}).focus();
  await page.keyboard.press('Escape');
  await expect(summary).toHaveText('49 selected');
  await listRows(page).nth(0).getByRole('checkbox').focus();
  await page.keyboard.press('Escape');
  await expect(dock).toHaveCount(0);
  await expect(footer).toBeVisible();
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
    const title = page.getByRole('heading', {name: 'Transactions', level: 1});
    const details = page.getByTestId('bank-transaction-inspector');

    // A finger that moves on is a scroll, not a hold.
    const first = await middleOf(0);
    await touch('touchStart', first);
    await touch('touchMove', {x: first.x, y: first.y - 40});
    await page.waitForTimeout(600);
    await touch('touchEnd');
    await expect(summary).toHaveCount(0);
    // Nor is one that slides sideways, where nothing scrolls.
    await pageScroller(page).evaluate((scroller) => scroller.scrollTo(0, 0));
    await touch('touchStart', first);
    await touch('touchMove', {x: first.x - 40, y: first.y});
    await page.waitForTimeout(600);
    await touch('touchEnd');
    await expect(summary).toHaveCount(0);

    await pageScroller(page).evaluate((scroller) => scroller.scrollTo(0, 0));
    // A finger held on the row's tile counts as one held anywhere else on the row.
    const tile = await boxOf(listRows(page).nth(1).getByTestId('merchant-logo-tile'));
    await touch('touchStart', {
      x: Math.round(tile.x + tile.width / 2),
      y: Math.round(tile.y + tile.height / 2),
    });
    // The row is picked while the finger is still down, and lifting it neither opens nor drops the row.
    await expect(box(1)).toBeChecked();
    await touch('touchEnd');
    await expect(summary).toHaveText('1 selected · -€10.00');
    await expect(title).toBeHidden();
    await expect(dock).toBeVisible();
    await expect(details).toHaveCount(0);
    await expect(box(1)).toBeChecked();
    // Every row now shows its checkbox in its tile's place.
    await expect(listRows(page).nth(4).getByTestId('merchant-logo-tile')).toBeHidden();

    await tapRow(2);
    await expect(summary).toHaveText('2 selected · -€20.00');
    await tapRow(1);
    await expect(box(1)).not.toBeChecked();
    await expect(summary).toHaveText('1 selected · -€10.00');
    // While picking, a held finger picks a row as a tap does.
    await touch('touchStart', await middleOf(3));
    await expect(box(3)).toBeChecked();
    await touch('touchEnd');
    await expect(summary).toHaveText('2 selected · -€20.00');
    await tapRow(3);
    await expect(summary).toHaveText('1 selected · -€10.00');

    // The rows shown add up, 49 payments of €10 and €25 of income; every matching row includes rows not loaded, so
    // no total shows.
    await page.getByRole('button', {name: 'Select all', exact: true}).tap();
    await expect(summary).toHaveText('50 selected · -€465.00');
    await page.getByRole('button', {name: 'All 120', exact: true}).tap();
    await expect(summary).toHaveText('All 120 selected');

    await page.getByRole('button', {name: 'Done'}).click();
    await expect(dock).toHaveCount(0);
    await expect(title).toBeVisible();
    await expect(page.getByRole('checkbox', {checked: true})).toHaveCount(0);
    // With nothing picked a tap opens the row again, and a tap on its tile picks it.
    await tapRow(2);
    await expect(details).toBeVisible();
    await details.getByRole('button', {name: 'Close transaction details'}).tap();
    await expect(details).toHaveCount(0);
    await box(3).tap();
    await expect(box(3)).toBeChecked();
    await expect(summary).toHaveText('1 selected · -€10.00');
    // Dropping the last row ends picking.
    await box(3).tap();
    await expect(dock).toHaveCount(0);
    await expect(title).toBeVisible();
  });

  test('a sheet keeps its search box in view while the on-screen keyboard opens over it and changes height', async ({
    page,
  }) => {
    await mockLedger(page, history());
    await page.goto('/transactions');
    await expect(listRows(page)).toHaveCount(50);
    // No test browser shows a keyboard: this stands in for one by shrinking the visual viewport from below, which is
    // how a phone reports it.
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
        open: () => page.getByRole('button', {name: 'Filter and sort'}).click(),
        search: page.getByRole('searchbox', {name: 'Search filters'}),
      },
      {
        open: async () => {
          await listRows(page).nth(0).getByRole('checkbox').tap();
          await dock.getByRole('button', {name: 'Tag'}).click();
        },
        search: page.getByTestId('bulk-tag-sheet').getByRole('combobox'),
      },
      {
        open: () => dock.getByRole('button', {name: 'Category'}).click(),
        search: page.getByRole('searchbox', {name: 'Search categories'}),
      },
    ];
    for (const [index, {open, search}] of sheets.entries()) {
      await open();
      // The box is tapped while the sheet is a quarter of the way up.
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
      // Each of these sheets is taller than the room left, so it takes all of it under the 16px it keeps clear.
      expect((await boxOf(sheet)).y, `sheet ${index} over the keyboard`).toBe(16);
      // The keyboard loses a row, as when its suggestions close.
      await keyboard(250);
      await expect.poll(() => inView(search), `sheet ${index} over a shorter keyboard`).toBe(true);
      // The keyboard closes after the box has lost focus, as when a button in the sheet is tapped: the sheet comes
      // back down to the bottom of the screen.
      await search.blur();
      await keyboard(0);
      await expect
        .poll(async () => {
          const {y, height} = await boxOf(sheet);
          return y + height;
        }, `sheet ${index} with the keyboard closed`)
        .toBe(page.viewportSize()!.height);
      // A browser bar or a rounded pixel also shortens the visual viewport; the sheet keeps its own height limit then.
      const limit = () => sheet.evaluate((element) => getComputedStyle(element).maxHeight);
      const ownLimit = await limit();
      await keyboard(40);
      expect(await limit(), `sheet ${index} with no keyboard`).toBe(ownLimit);
      await keyboard(0);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
  });

  test('the search box shows its whole focus outline, and turning the phone keeps what is being typed', async ({
    page,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    await mockLedger(page, history());
    await page.goto('/transactions');
    await expect(listRows(page)).toHaveCount(50);
    const header = page.getByTestId('app-phone-header');
    await page.getByRole('button', {name: 'Search', exact: true}).click();
    const search = page.getByRole('searchbox', {name: 'Search transactions'});
    await expect(search).toBeFocused();
    await expect(search).toHaveCSS('outline-style', 'solid');
    // The bar is at the screen's top edge, which cuts off anything drawn above it.
    expect(
      await search.evaluate((field) => {
        const {outlineWidth, outlineOffset} = getComputedStyle(field);
        return (
          field.getBoundingClientRect().top - parseFloat(outlineWidth) - parseFloat(outlineOffset)
        );
      }),
    ).toBeGreaterThanOrEqual(0);
    // Held still, so the text is still inside the pause before it applies when the phone turns.
    await page.clock.pauseAt(new Date((await page.evaluate(() => Date.now())) + 1000));
    await search.pressSequentially('rai');
    await page.setViewportSize({width: 844, height: 390});
    await expect(header).toBeHidden();
    await expect(search).toHaveValue('rai');
    await expect(search).toBeFocused();
    await page.clock.resume();
    // Begun in the wide toolbar's own field, it stays open upright.
    await search.blur();
    await search.click();
    await page.setViewportSize({width: 390, height: 844});
    await expect(header).toBeVisible();
    await expect(search).toBeVisible();
    await expect(search).toBeFocused();
    await expect(search).toHaveValue('rai');
  });

  test('turning the phone keeps the tag being typed for selected rows', async ({page}) => {
    await page.setViewportSize({width: 390, height: 844});
    await mockLedger(page, history());
    await page.goto('/transactions');
    await expect(listRows(page)).toHaveCount(50);
    // Sideways the dock moves into the list, with its sheet still open over it.
    await listRows(page).nth(0).getByRole('checkbox').tap();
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

  test('a row held while the search box is open starts picking, and Done brings the header back with the search in force', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'A held finger is sent through Chromium CDP.');
    const requests = await mockLedger(page, history());
    await page.goto('/transactions');
    await expect(listRows(page)).toHaveCount(50);
    const toolbar = page.getByTestId('transactions-toolbar');
    const field = page.getByRole('searchbox', {name: 'Search transactions'});
    await toolbar.getByRole('button', {name: 'Search', exact: true}).click();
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

    await page.getByRole('button', {name: 'Done'}).click();
    // The header is as it was before the search box opened: the buttons show, the search one filled.
    await expect(toolbar.getByRole('button', {name: 'Search: Shop'})).toBeVisible();
    await expect(toolbar.getByRole('button', {name: 'More', exact: true})).toBeVisible();
    await expect(field).toBeHidden();
    await expect(page).toHaveURL(/search=Shop/);
    expect(last(requests.list)?.get('filter[search]')).toBe('Shop');
  });

  test('the header holds the search, Filter and sort, and More as buttons, and the search takes the line while it is used', async ({
    page,
  }) => {
    const requests = await mockLedger(page, history());
    await page.goto('/transactions');
    await expect(listRows(page)).toHaveCount(50);
    const toolbar = page.getByTestId('transactions-toolbar');
    const title = page.getByRole('heading', {name: 'Transactions', level: 1});
    const field = page.getByRole('searchbox', {name: 'Search transactions'});
    const buttons = ['Search', 'Filter and sort', 'More'].map((name) =>
      toolbar.getByRole('button', {name, exact: true}),
    );
    const [titleBox, ...boxes] = await Promise.all([boxOf(title), ...buttons.map(boxOf)]);
    for (const [index, button] of boxes.entries()) {
      expect(button.width, 'a touch target').toBeGreaterThanOrEqual(44);
      expect(button.height).toBeGreaterThanOrEqual(44);
      expect(
        Math.abs(button.y + button.height / 2 - titleBox.y - titleBox.height / 2),
      ).toBeLessThan(1);
      if (index > 0)
        expect(button.x).toBeGreaterThanOrEqual(boxes[index - 1].x + boxes[index - 1].width);
    }
    await expect(field).toBeHidden();
    expect(await title.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
      true,
    );
    // The uncategorized count sits on the title's line, between the title and the buttons.
    const chip = await boxOf(uncategorizedChip(page));
    expect(Math.abs(chip.y + chip.height / 2 - titleBox.y - titleBox.height / 2)).toBeLessThan(1);
    expect(chip.x).toBeGreaterThanOrEqual(titleBox.x + titleBox.width);
    expect(chip.x + chip.width).toBeLessThanOrEqual(boxes[0].x);
    expect(chip.height).toBeGreaterThanOrEqual(44);

    await buttons[0].click();
    await expect(field).toBeFocused();
    await expect(buttons[2]).toBeHidden();
    await page.keyboard.type('Shop 12');
    await expect.poll(() => last(requests.list)?.get('filter[search]')).toBe('Shop 12');
    // Leaving the field keeps the search and brings the buttons back, the search one filled.
    await field.blur();
    await expect(field).toBeHidden();
    const active = toolbar.getByRole('button', {name: 'Search: Shop 12'});
    await expect(active).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(buttons[2]).toBeVisible();
    await active.click();
    await expect(field).toHaveValue('Shop 12');
    await toolbar.getByRole('button', {name: 'Close search'}).click();
    await expect(field).toBeHidden();
    await expect(page).not.toHaveURL(/search=/);
    await expect(buttons[0]).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    // Closing also drops what was typed a moment ago, before the list was asked for it.
    await buttons[0].click();
    await page.keyboard.type('Shop 3');
    await toolbar.getByRole('button', {name: 'Close search'}).click();
    await buttons[0].click();
    await expect(field).toHaveValue('');
    await field.blur();
    await expect(buttons[0]).toBeVisible();
    await expect(page).not.toHaveURL(/search=/);
    // Safari leaves focus in the field when a button is tapped, so the field blurs to nothing before the click lands:
    // the field's × and the search's × act on that click.
    const tapLeavingFocus = async (button: Locator) => {
      await button.evaluate((element) => {
        for (const type of ['pointerdown', 'pointerup'])
          element.dispatchEvent(new PointerEvent(type, {bubbles: true, pointerType: 'touch'}));
        (document.activeElement as HTMLElement).blur();
      });
      await expect(button).toBeVisible();
      await button.dispatchEvent('click');
    };
    await buttons[0].click();
    await page.keyboard.type('Shop 12');
    await expect(page).toHaveURL(/search=Shop/);
    await tapLeavingFocus(toolbar.getByRole('button', {name: 'Clear search'}));
    await expect(field).toHaveValue('');
    await expect(page).not.toHaveURL(/search=/);
    await field.fill('Shop 12');
    await expect(page).toHaveURL(/search=Shop/);
    await tapLeavingFocus(toolbar.getByRole('button', {name: 'Close search'}));
    await expect(field).toBeHidden();
    await expect(page).not.toHaveURL(/search=/);
    await expect(buttons[0]).toHaveAccessibleName('Search');

    // More holds what the list does less often.
    await buttons[2].click();
    await expect(page.getByRole('menuitem')).toHaveText(['Select', 'Export this view']);
    await animationsSettled(page.getByRole('menu'));
    for (const item of await page.getByRole('menuitem').all())
      expect((await boxOf(item)).height).toBeGreaterThanOrEqual(44);
    await expectNoHorizontalOverflow(page);
  });
});

test('keeps the header to one line, pinned under the top bar, and the totals pinned under the list, with every filter in force and the rail at 1440, 1024, 390 and 320px', async ({
  page,
}) => {
  test.slow();
  const {search, chipList, chips, toolbar, footer, toolbarLayout, openRail, expectPinned} =
    await everyFilterInForce(page);
  for (const width of [1440, 1024, 390, 320]) {
    await page.setViewportSize({width, height: 900});
    await page.goto(`/transactions?${search}`);
    await expect(chips).toHaveCount(10);
    await expect.poll(() => textOf(summaryLine(page))).toMatch(/ 114 transactions /);
    if (width >= 1024) {
      await page.mouse.move(0, 0);
      const allLayout = await toolbarLayout();
      expect(allLayout, `${width}px toolbar`).toMatchObject({height: 48, rows: 1, fits: true});
      await expect(toolbar).not.toHaveAttribute('data-stuck');
      const card = await contentBox(page);
      await expectPinned(card.top + 48, card.bottom);
      const clear = page.getByRole('button', {name: 'Clear', exact: true});
      expect(Math.round((await boxOf(clear)).y), `${width}px Clear beside the chips`).toBe(
        Math.round((await boxOf(chips.first())).y),
      );
      const covered = listRows(page).nth(12);
      const coveredBox = await boxOf(covered.getByRole('checkbox'));
      await pageScroller(page).evaluate(
        (scroller, by) => scroller.scrollBy(0, by),
        coveredBox.y + coveredBox.height - card.bottom + 8,
      );
      await listRows(page)
        .nth(11)
        .getByRole('button')
        .last()
        .evaluate((button) => button.focus({preventScroll: true}));
      await page.keyboard.press('Tab');
      await expect(covered.getByRole('checkbox')).toBeFocused();
      const focused = await boxOf(covered.getByRole('checkbox'));
      expect(
        focused.y + focused.height,
        `${width}px focused row clear of the totals`,
      ).toBeLessThanOrEqual((await boxOf(footer)).y);
      await pageScroller(page).evaluate((scroller) => scroller.scrollTo(0, 0));
      await openRail();
      expect(await toolbarLayout(), `${width}px toolbar beside the rail`).toEqual(allLayout);
    } else {
      const header = await boxOf(page.getByTestId('app-phone-header'));
      const dockBand = await page
        .locator('main')
        .evaluate(
          (main) =>
            main.getBoundingClientRect().bottom - parseFloat(getComputedStyle(main).paddingBottom),
        );
      await expectPinned(header.y + header.height, dockBand);
      expect(await toolbarLayout(), `${width}px header`).toMatchObject({
        height: 48,
        rows: 1,
        fits: true,
      });
    }
    const tops = await chips.evaluateAll((buttons) =>
      buttons.map((button) => Math.round(button.getBoundingClientRect().top)),
    );
    const scrolls = await chipList.evaluate((list) => {
      const scroller = list.closest<HTMLElement>('[data-radix-scroll-area-viewport]') ?? list;
      return scroller.scrollWidth > scroller.clientWidth;
    });
    expect(new Set(tops).size, `${width}px chip rows`).toBe(1);
    expect(scrolls, `${width}px chips scroll`).toBe(true);
    expect((await boxOf(listRows(page).first())).y, `${width}px first row`).toBeLessThan(
      width >= 1024 ? 420 : 520,
    );
    const twoCategories = chips.filter({hasText: 'Housing and utilities'});
    await expect(twoCategories).toHaveAttribute(
      'title',
      'Housing and utilities, Taxes and government',
    );
    await expect(twoCategories.getByRole('button', {name: /^Remove/})).toHaveAccessibleName(
      'Remove filter: Housing and utilities, Taxes and government',
    );
    expect(await brokenAmounts(page.locator('main'))).toEqual([]);
    await expectNoHorizontalOverflow(page);
  }
});

test('with every filter in force, the filter menu fits each filter on its row at 1440, 1024, 390 and 320px', async ({
  page,
}) => {
  test.slow();
  const {search, chips} = await everyFilterInForce(page);
  await storeTheme(page, 'light');
  for (const width of [1440, 1024, 390, 320]) {
    await page.setViewportSize({width, height: 900});
    if (width === 320) await storeTheme(page, 'dark');
    await page.goto(`/transactions?${search}`);
    await expectTheme(page, width === 320 ? 'dark' : 'light');
    await expect(chips).toHaveCount(10);
    await page.getByTestId('bank-transaction-filters-trigger').click();
    const panel = page.getByTestId('bank-transaction-filters');
    await animationsSettled(panel);
    const panelBox = await boxOf(panel);
    for (const row of await panel.getByRole('listitem').getByRole('button').all()) {
      const box = await boxOf(row);
      expect(box.x + box.width, `${width}px filter row`).toBeLessThanOrEqual(
        panelBox.x + panelBox.width,
      );
      expect(await row.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
        true,
      );
      if (width < 768) expect(box.height, `${width}px sheet row`).toBeGreaterThanOrEqual(48);
    }
    if (width < 768) {
      await expectOnCard(panel);
      await openTransactionFilter(page, 'Newest first', 'Sort by');
      for (const option of await panel.getByRole('radio').all())
        expect((await boxOf(option)).height, `${width}px sort option`).toBeGreaterThanOrEqual(48);
    }
    if (width < 1024) {
      await openTransactionFilter(page, 'Categories');
      const [sheet, options] = await Promise.all([
        panel.evaluate((element) => getComputedStyle(element).backgroundColor),
        panel
          .locator('[cmdk-root]')
          .evaluate((element) => getComputedStyle(element).backgroundColor),
      ]);
      expect(sheet).not.toBe('rgba(0, 0, 0, 0)');
      expect(options, `${width}px options on the sheet`).toBe('rgba(0, 0, 0, 0)');
      for (const option of (await panel.getByRole('option').all()).slice(0, 4))
        expect((await boxOf(option)).height).toBeGreaterThanOrEqual(48);
      await expect(
        panel.locator('[data-radix-scroll-area-viewport]').getByPlaceholder('Search categories…'),
      ).toHaveCount(0);
    }
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
  }
});
