import type {Locator, Page} from '@playwright/test';
import type {
  BankConnection,
  BankTransaction,
  BankTransactionBulkCategoryPreview,
  BankTransactionBulkCategoryPreviewRequest,
  BankTransactionCategoryImpact,
  BankTransactionDayTotals,
  BankTransactionTotals,
  MerchantGroup,
  MerchantGroupPeriods,
} from '@wisp/contracts';
import {BANK_TRANSACTION_CATEGORIES} from '@wisp/contracts';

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
  boxOf,
  expectNoHorizontalOverflow,
  swipeDrawerDown,
} from '../../utils/layout';
import {countAfterToasts} from '../../utils/toasts';
import {openTransactionFilter} from '../../utils/transaction-filters';

// The Transactions page against synthetic lists: day groups, paging, the rail, To check, filter chips and layout.
test.use({storageState: {cookies: [], origins: []}, timezoneId: 'Europe/Amsterdam'});

const NOW = new Date('2026-11-10T12:00:00+01:00');
const [CURRENT_ACCOUNT, SAVINGS_ACCOUNT] = MOCK_CONNECTION.bankAccounts;
/** A closed account at the same bank and in the same currency: its rows stay in the list. */
const CLOSED_ACCOUNT = {
  ...SAVINGS_ACCOUNT,
  id: '00000000-0000-4000-8000-000000000099',
  name: 'Mock closed account',
  isActive: false,
};

type Row = BankTransaction;

/** One synthetic row on `bookingDate`, booked to the current account unless it says otherwise. */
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

/** The rows To check holds: the AI could not place them, or their categorisation failed. */
const toCheck = (candidate: Row) =>
  candidate.category === 'NEEDS_REVIEW' ||
  (candidate.categoryStatus === 'FAILED' && candidate.category === null);

/** 120 rows: two today, two yesterday, two on Sunday, a block on 1 October and the rest last year. */
const history = (): Row[] =>
  Array.from({length: 120}, (_, index) =>
    row(
      index,
      index < 2
        ? '2026-11-10'
        : index < 4
          ? '2026-11-09'
          : index < 6
            ? '2026-11-08'
            : index < 48
              ? '2026-10-01'
              : index < 50
                ? '2025-12-31'
                : '2025-06-01',
      // Three rows to check: two the AI could not place, one of them income, and one that failed.
      index === 1
        ? {category: 'NEEDS_REVIEW'}
        : index === 4
          ? {category: null, categoryStatus: 'FAILED'}
          : index === 5
            ? {
                amount: '25.00',
                amountInBaseCurrency: '25.00',
                creditDebitIndicator: 'CRDT',
                direction: 'INCOME',
                cashFlowTreatment: 'INCOME',
                category: 'NEEDS_REVIEW',
              }
            : index % 3 === 0
              ? {category: 'SHOPPING'}
              : {},
    ),
  );

const connection = (accounts: 'one' | 'several'): BankConnection => ({
  ...MOCK_CONNECTION,
  bankAccounts:
    accounts === 'one' ? [CURRENT_ACCOUNT] : [CURRENT_ACCOUNT, SAVINGS_ACCOUNT, CLOSED_ACCOUNT],
});

/**
 * Answers the list, its totals, its day totals, the review counts, each row's details and category corrections from
 * `rows`, the way the API filters, pages and saves them. A correction's preview offers the other rows with the same
 * name.
 */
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
  };
  await page.clock.setFixedTime(NOW);
  await mockJson(page, '**/accounts/me', createAccount({baseCurrency: 'EUR'}));
  await mockBankConnections(page, [connection(accounts)]);
  // The mock connection has no logo of its own, so the details look its bank up in the provider's list.
  await mockJson(page, '**/bank-connections/aspsps', []);
  await mockBankRefresh(page);
  await page.route('**/bank-transactions/review-counts', (route) => {
    const count = rows.filter(toCheck).length;
    return fulfillJson(route, {...EMPTY_REVIEW_COUNTS, needsReview: count, needsAttention: count});
  });
  const matching = (params: URLSearchParams) => {
    const categories = params.getAll('filter[categories][]');
    const baseAmount = params.get('filter[baseAmount]');
    const from = params.get('filter[date][from]');
    const to = params.get('filter[date][to]');
    return rows.filter(
      (candidate) =>
        (params.get('filter[needsAttention]') !== 'true' || toCheck(candidate)) &&
        (categories.length === 0 || categories.includes(String(candidate.category))) &&
        (!baseAmount || (baseAmount === 'MISSING') === (candidate.amountInBaseCurrency === null)) &&
        (!from || candidate.date! >= from) &&
        (!to || candidate.date! <= to),
    );
  };
  /** Spent and earned in EUR, as the API sums them: rows without a EUR amount count in neither. */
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
    return fulfillJson(route, {
      action: others.length > 0 ? (recheck ? 'RECHECK' : 'APPLY') : null,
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
  // A bulk category's preview offers the rows the test puts in `bulkOthers`.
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
    for (const [index, candidate] of rows.entries())
      if (candidate.id === id || body.applyToTransactionIds.includes(candidate.id))
        rows[index] = {
          ...candidate,
          category: body.category as Row['category'],
          categoryStatus: 'COMPLETED',
          categorySource: 'MANUAL',
        };
    return fulfillJson(
      route,
      rows.find((candidate) => candidate.id === id),
    );
  });
  return requests;
}

const listRows = (page: Page) => page.getByTestId(/^bank-transaction-row-/);
const ledger = (page: Page) => page.getByTestId('bank-transaction-ledger');
const summaryLine = (page: Page) => page.getByTestId('bank-transactions-summary-strip');
const last = <T>(items: T[]) => items[items.length - 1];
/** What a card reads, one space between its lines. */
const textOf = (locator: Locator) =>
  locator.evaluate((element: HTMLElement) => element.innerText.replace(/\s+/g, ' ').trim());

const ALL_TOTALS = 'Transactions 120 Spent €1,190.00 Income +€25.00 Net -€1,165.00';
const SHOPPING_TOTALS = 'Transactions 40 Spent €400.00 Income €0.00 Net -€400.00';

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
  // The summary line above the list shows the whole list's totals.
  await expect.poll(() => textOf(summaryLine(page))).toBe(ALL_TOTALS);
  // A day's money in is green, like income in the summary line.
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
  // A day that runs across pages stays one card, under one total.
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

  // Ordered by amount the list is one card, each row with its date beside the counterparty.
  await page.getByRole('button', {name: 'Order: Newest first'}).click();
  await page.getByRole('menuitemradio', {name: 'Largest in first'}).click();
  await expect(ledger(page).getByRole('heading')).toHaveCount(0);
  await expect(page.getByRole('list', {name: 'Transactions'})).toBeVisible();
  await expect(listRows(page).first()).toContainText('Example Shop 6');
  await expect(listRows(page).first()).toContainText('8 Nov');
  await expect(listRows(page)).toHaveCount(50);
});

test('the summary line follows the filters, swapping once both list and totals arrive', async ({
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
  // A day header shows only its own filter's total: none while it loads, never the previous filter's.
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
  await expect.poll(() => textOf(totals)).toBe(ALL_TOTALS);
});

test('names the rows a total leaves out without an amount in the reporting currency, and lists them', async ({
  page,
}) => {
  // Two shopping rows in another currency that has no EUR amount yet.
  const rows = history().map((candidate, index) =>
    index === 9 || index === 12
      ? {...candidate, currency: 'CHF', amount: '-30.00', amountInBaseCurrency: null}
      : candidate,
  );
  const requests = await mockLedger(page, rows);
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto(`/transactions?categories=${encodeURIComponent('["SHOPPING"]')}`);
  const totals = summaryLine(page);
  await expect
    .poll(() => textOf(totals))
    .toBe(
      'Transactions 40 Spent €380.00 Income €0.00 Net -€380.00 2 transactions aren’t included in EUR totals',
    );
  const missing = page.getByRole('link', {name: '2 transactions aren’t included in EUR totals'});

  await missing.click();

  await expect(page).toHaveURL(/baseAmount=MISSING/);
  expect(last(requests.list)?.get('filter[categories][]')).toBe('SHOPPING');
  await expect(listRows(page)).toHaveCount(2);
  await expect(totals.getByRole('definition').first()).toHaveText('2');
  await expect(missing).toHaveCount(0);
  await page.getByRole('button', {name: 'Remove filter: Missing EUR amount'}).click();
  await expect(page).not.toHaveURL(/baseAmount/);
  await expect(totals.getByRole('definition').first()).toHaveText('40');
});

test('opens a row in the rail beside the list, checks To check rows by picking a category, and keeps chips in the address', async ({
  page,
}) => {
  // The failed row has the same payee as one the AI could not place, so checking one offers the other.
  const rows = history();
  rows[4] = {...rows[4], displayDescription: rows[1].displayDescription};
  const requests = await mockLedger(page, rows);
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/transactions');
  await expect(listRows(page)).toHaveCount(50);
  await expect.poll(() => textOf(summaryLine(page))).toBe(ALL_TOTALS);
  const fullList = await boxOf(ledger(page));

  // A row opens in the rail down the window's right side, at its own address; the list narrows beside it.
  const opened = page.getByTestId(`bank-transaction-row-${rows[2].id}`).getByRole('button');
  await opened.click();
  await expect(page).toHaveURL(new RegExp(`transactionId=${rows[2].id}`));
  const rail = page.getByRole('complementary', {name: 'Transaction details'});
  await expect(rail.getByRole('heading', {name: 'Example Shop 3'})).toBeVisible();
  await expect(opened).toHaveAttribute('aria-current', 'true');
  // Once the rail has slid in and the list has narrowed, they sit side by side.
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
    .toEqual({beside: true, narrowed: true, edges: [0, 900, 0]});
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

  // To check is a tab with its count and a way through its rows one by one; its rows show no guessed category.
  const tab = page.getByRole('tab', {name: /^To check/});
  await expect(tab).toHaveText(/^To check\s*3$/);
  await tab.click();
  await expect(page).toHaveURL(/needsAttention=true/);
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  await expect(listRows(page)).toHaveCount(3);
  expect(last(requests.list)?.get('filter[needsAttention]')).toBe('true');
  await expect.poll(() => textOf(summaryLine(page))).toMatch(/^Transactions 3 /);
  for (const index of [1, 4, 5])
    await expect(
      page.getByTestId(`bank-transaction-row-${rows[index].id}`).getByTestId('ledger-row-category'),
    ).toHaveText('To check');

  // Checking a row is picking its category; there is no guess to confirm.
  await page.getByTestId(`bank-transaction-row-${rows[1].id}`).getByRole('button').click();
  const category = rail.getByRole('combobox', {name: 'Transaction category'});
  await expect(category).toHaveText('Pick a category');
  await expect(rail.getByTestId('bank-transaction-category-status')).toHaveText('To check');
  await expect(page.getByRole('button', {name: /Looks right|Mark checked/})).toHaveCount(0);
  await category.click();
  await expect(category).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('option', {name: 'Needs review'})).toHaveCount(0);
  // The list has its own search.
  await page.getByPlaceholder('Search categories...').fill('groc');
  await expect(page.getByRole('option')).toHaveText(['Groceries']);
  await page.getByRole('option', {name: 'Groceries', exact: true}).click();
  // Updating the payee's other transactions happens in the rail.
  const step = rail.getByRole('region', {
    name: 'Move other Example Shop 2 payments to Groceries too?',
  });
  await expect(step).toContainText('1 other Example Shop 2 payment can follow:');
  // The corrected row leaves To check at once, before the list's refresh answers.
  let releaseRefresh!: () => void;
  const refreshHeld = new Promise<void>((resolve) => (releaseRefresh = resolve));
  await page.route('**/bank-transactions?**', async (route) => {
    if (requests.writes.length > 0) await refreshHeld;
    await route.fallback();
  });
  await step.getByRole('button', {name: 'Move all 1 to Groceries', exact: true}).click();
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
  // Both rows leave To check, and its count follows.
  await expect(listRows(page)).toHaveCount(1);
  await expect(tab).toHaveText(/^To check\s*1$/);
  await page.keyboard.press('Escape');
  await expect(page).not.toHaveURL(/transactionId/);

  // The list stays usable beside an open row; Close then keeps the list as it was changed.
  await page.getByTestId(`bank-transaction-row-${rows[5].id}`).getByRole('button').click();
  await expect(rail.getByRole('heading', {name: 'Example Shop 6'})).toBeVisible();
  await page.getByRole('tab', {name: 'All'}).click();
  await expect(page).not.toHaveURL(/needsAttention/);
  await expect(listRows(page)).toHaveCount(50);
  await expect(rail.getByRole('heading', {name: 'Example Shop 6'})).toBeVisible();
  await rail.getByRole('button', {name: 'Close transaction details'}).click();
  await expect(page).not.toHaveURL(/transactionId/);
  await expect(page.getByRole('tab', {name: 'All'})).toHaveAttribute('aria-selected', 'true');
  await expect.poll(() => textOf(summaryLine(page))).toBe(ALL_TOTALS);

  // Filters are chips kept in the address; the totals follow them.
  await openTransactionFilter(page, 'Categories');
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

test('on a desktop, One by one opens as a dialog whose categories scroll under its fixed card, stepped with the arrow keys', async ({
  page,
}) => {
  // The failed row has the same payee as one the AI could not place, so checking one offers the other.
  // Each row carries a bank description of 500 characters over several lines.
  const longDescription = Array.from({length: 10}, (_, line) =>
    `SEPA Overboeking ${line + 1} Example Shop Omschrijving: order 0000${line}`.padEnd(49, '.'),
  ).join('\n');
  const rows = history().map((candidate) => ({...candidate, description: longDescription}));
  rows[4] = {...rows[4], displayDescription: rows[1].displayDescription};
  await mockLedger(page, rows);
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/transactions?needsAttention=true');
  await expect(listRows(page)).toHaveCount(3);
  // On a desktop, One by one is a dialog over the list: categories in rows of three that line up with the card and
  // scroll under it while the card stays put, and ← and → to step through without lighting Close.
  await page.getByRole('button', {name: 'One by one'}).click();
  const walk = page.getByTestId('to-check-one-by-one');
  await expect(walk).toHaveRole('dialog');
  await expect(walk.getByTestId('one-by-one-progress')).toHaveText('1 of 3');
  const walkCard = walk.getByTestId('one-by-one-card');
  await animationsSettled(walk);
  // A long description scrolls in its own box under the card's figures, so the categories keep their room.
  const description = walk.getByTestId('one-by-one-description');
  expect((await boxOf(description)).height).toBeLessThanOrEqual(112);
  const descriptionScroll = description.locator('[data-radix-scroll-area-viewport]');
  await descriptionScroll.hover();
  await page.mouse.wheel(0, 100);
  await expect.poll(() => descriptionScroll.evaluate((box) => box.scrollTop)).toBeGreaterThan(0);
  const [walkBox, cardBox, tileBoxes] = await Promise.all([
    boxOf(walk),
    boxOf(walkCard),
    walk.locator('[data-category-tile]').evaluateAll((tiles) =>
      tiles.slice(0, 4).map((tile) => {
        const {left, right, top} = tile.getBoundingClientRect();
        return {left: Math.round(left), right: Math.round(right), top};
      }),
    ),
  ]);
  expect(walkBox.width).toBeLessThan(900);
  expect(new Set(tileBoxes.slice(0, 3).map(({top}) => top)).size).toBe(1);
  expect(tileBoxes[3].top).toBeGreaterThan(tileBoxes[0].top);
  expect(tileBoxes[0].left).toBe(Math.round(cardBox.x));
  expect(tileBoxes[2].right).toBe(Math.round(cardBox.x + cardBox.width));
  const categoriesBox = walk
    .locator('[data-radix-scroll-area-viewport]')
    .filter({has: page.getByRole('group', {name: 'Categories'})});
  await categoriesBox.hover();
  await page.mouse.wheel(0, 200);
  await expect.poll(() => categoriesBox.evaluate((box) => box.scrollTop)).toBeGreaterThan(0);
  expect((await boxOf(walkCard)).y).toBe(cardBox.y);
  await page.keyboard.press('ArrowRight');
  await expect(walk.getByTestId('one-by-one-progress')).toHaveText('2 of 3');
  await page.keyboard.press('ArrowLeft');
  await expect(walk.getByTestId('one-by-one-progress')).toHaveText('1 of 3');
  await expect(walk.getByRole('button', {name: 'Close one by one'})).not.toBeFocused();
  // The payee question rises over the dialog's foot and sits right under the categories, which keep the rest.
  await walk.locator('[data-category-tile]').first().click();
  const asking = walk.getByRole('dialog', {name: /^Also put 1 other /});
  await animationsSettled(asking);
  const [askingBox, categoriesArea] = await Promise.all([boxOf(asking), boxOf(categoriesBox)]);
  expect(Math.round(askingBox.y)).toBe(Math.round(categoriesArea.y + categoriesArea.height));
  await page.keyboard.press('Escape');
  await expect(asking).toHaveCount(0);
  // Skipped to its end in a short window, the walk's last page scrolls with the app's own thin bar.
  const done = walk.getByRole('region', {name: 'All checked'});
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
  await expect(listRows(page)).toHaveCount(3);
  // Close stepped back to the list, so Back leaves the page rather than open One by one again.
  await page.goBack();
  await expect(page).not.toHaveURL(/\/transactions/);
});

test('one Close leaves the rail and keeps a list changed beside it, after a link to a row or a link inside its details', async ({
  page,
}) => {
  // Two legs of an own transfer, each linking to the other from its details.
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
  const toCheckTab = page.getByRole('tab', {name: /^To check/});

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

  // A link to one row, then the list changed beside it.
  await page.goto(`/transactions?transactionId=${rows[2].id}`);
  await expect(rail.getByRole('heading', {name: 'Example Shop 3'})).toBeVisible();
  await toCheckTab.click();
  await expect(listRows(page)).toHaveCount(3);
  // A reload keeps what Close does.
  await page.reload();
  await expect(rail.getByRole('heading', {name: 'Example Shop 3'})).toBeVisible();
  await close.click();
  await expect(page).not.toHaveURL(/transactionId/);
  await expect(page).toHaveURL(/needsAttention=true/);
  await expect.poll(() => textOf(summaryLine(page))).toMatch(/^Transactions 3 /);

  // A row opened from the list, the list changed, then a link inside the details to the other leg.
  await page.getByRole('tab', {name: 'All'}).click();
  await page.getByTestId(`bank-transaction-row-${rows[2].id}`).getByRole('button').click();
  await expect(rail.getByRole('heading', {name: 'Example Shop 3'})).toBeVisible();
  await toCheckTab.click();
  await expect(listRows(page)).toHaveCount(3);
  await rail.getByTestId('movement-counterpart').click();
  await expect(rail.getByRole('heading', {name: 'Example Shop 4'})).toBeVisible();
  await close.click();
  await expect(page).not.toHaveURL(/transactionId/);
  await expect(toCheckTab).toHaveAttribute('aria-selected', 'true');
});

test('To check says all checked and shows no count while nothing waits', async ({page}) => {
  await mockLedger(
    page,
    history().map((candidate) =>
      toCheck(candidate)
        ? {...candidate, category: 'GROCERIES', categoryStatus: 'COMPLETED'}
        : candidate,
    ),
  );
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/transactions');
  await expect(listRows(page)).toHaveCount(50);
  const tab = page.getByRole('tab', {name: /^To check/});
  await expect(tab).toHaveText('To check');
  await expect(page.getByRole('region', {name: 'To check', exact: true})).toHaveCount(0);
  await tab.click();
  await expect(page.getByRole('heading', {name: 'All checked'})).toBeVisible();
  await expect(listRows(page)).toHaveCount(0);
});

test('+ Add filter lists the filters, then one filter’s options under a fixed search, as tall as they need up to its cap', async ({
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
  const filters = panel.getByRole('listitem').getByRole('button');
  await expect(filters).toHaveText([
    /^Date\s*Any/,
    /^Categories\s*Any/,
    /^Cash flow\s*Any/,
    /^Bank accounts\s*Any/,
    /^Category source\s*Any/,
  ]);
  // The list of filters is only as tall as its five rows.
  const listHeight = (await boxOf(panel)).height;
  expect(listHeight).toBeLessThan(400);

  // One scroll region: the chosen filter's options, never a box of their own inside it, and never the search.
  const scrollers = () =>
    panel.evaluate((root) => ({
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
  const viewport = panel.locator('[data-radix-scroll-area-viewport]');
  // The list keeps 8px above its first filter and below its last, as each filter's options do.
  const [listBox, firstFilter, lastFilter] = await Promise.all([
    boxOf(viewport),
    boxOf(filters.first()),
    boxOf(filters.last()),
  ]);
  expect(Math.round(firstFilter.y - listBox.y)).toBe(8);
  expect(Math.round(listBox.y + listBox.height - lastFilter.y - lastFilter.height)).toBe(8);

  // Date: the quick ranges and a whole month fit without scrolling, the month and year in the app's own menus.
  await openTransactionFilter(page, 'Date');
  await expect(panel.getByRole('combobox', {name: 'Month', exact: true})).toBeVisible();
  await expect(panel.locator('select')).toHaveCount(0);
  // A quick range keeps its text colour under the pointer.
  const lastMonth = panel.getByRole('radio', {name: 'Last 30 days'});
  const restingColour = await lastMonth.evaluate((element) => getComputedStyle(element).color);
  await lastMonth.hover();
  // Read once the hover's colour transition has run.
  await animationsSettled(lastMonth);
  expect(await lastMonth.evaluate((element) => getComputedStyle(element).color)).toBe(
    restingColour,
  );
  expect(await viewport.evaluate((element) => element.scrollHeight <= element.clientHeight)).toBe(
    true,
  );
  // So does a month that spans six weeks.
  await panel.getByRole('combobox', {name: 'Month', exact: true}).click();
  await page.getByRole('option', {name: 'May', exact: true}).click();
  await expect(panel.getByRole('grid').getByRole('row')).toHaveCount(7);
  await expect
    .poll(() => viewport.evaluate((element) => element.scrollHeight <= element.clientHeight))
    .toBe(true);
  await panel.getByRole('button', {name: 'Back to filters'}).click();

  // Categories: more than fit, so the panel takes its full height and only the options scroll under the search.
  await openTransactionFilter(page, 'Categories');
  await expect.poll(scrollers).toEqual({areas: 1, nested: 0});
  await expect.poll(async () => (await boxOf(panel)).height).toBeGreaterThan(listHeight);
  const fullHeight = (await boxOf(panel)).height;
  const search = panel.getByPlaceholder('Search categories...');
  const searchBefore = await boxOf(search);
  await viewport.hover();
  await page.mouse.wheel(0, 400);
  await expect.poll(() => viewport.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  expect((await boxOf(search)).y).toBeCloseTo(searchBefore.y, 0);
  await page.mouse.wheel(0, -2000);
  // Not categorized wears the same boxed icon as every category.
  const icon = (name: string) =>
    panel
      .getByRole('option', {name, exact: true})
      .locator('span[aria-hidden="true"]')
      .evaluate((element) => {
        const {width, height} = element.getBoundingClientRect();
        return {width, height, border: getComputedStyle(element).borderTopWidth};
      });
  expect(await icon('Not categorized')).toEqual(await icon('Groceries'));

  for (const name of ['Home improvement', 'Taxes and government'])
    await panel.getByRole('option', {name, exact: true}).click();
  await expect(
    page.getByRole('button', {
      name: 'Remove filter: Home improvement, Taxes and government',
    }),
  ).toBeVisible();
  await panel.getByRole('button', {name: 'Back to filters'}).click();
  // Two long names are cut short inside the row, which keeps the panel's width.
  await expect(filters.nth(1)).toHaveText(/^Categories\s*Home improvement, Taxes and government/);
  const [row, panelBox] = await Promise.all([boxOf(filters.nth(1)), boxOf(panel)]);
  expect(row.x + row.width).toBeLessThanOrEqual(panelBox.x + panelBox.width);
  expect(
    await filters.nth(1).evaluate((element) => element.scrollWidth <= element.clientWidth),
  ).toBe(true);

  // Bank accounts: each by its own name over its bank and currency, the twins apart, and the panel fits the three.
  await openTransactionFilter(page, 'Bank accounts');
  await expect.poll(scrollers).toEqual({areas: 1, nested: 0});
  const accounts = panel.getByRole('option');
  await expect(accounts).toHaveCount(3);
  await expect(accounts.first()).toHaveText(
    `${CURRENT_ACCOUNT.details}${MOCK_CONNECTION.aspspName}·EUR`,
  );
  expect((await boxOf(panel)).height).toBeLessThan(fullHeight);
  await accounts.nth(2).hover();
  await expect(accounts.nth(2)).toHaveAttribute('data-selected', 'true');
  await expect(accounts.first()).not.toHaveAttribute('data-selected', 'true');
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(page).toHaveURL(/categories=%5B%22HOME_IMPROVEMENT%22/);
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
    needsAttention: 'true',
  });
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto(`/transactions?${params}`);

  const chips = page
    .getByRole('list', {name: 'Filters in force'})
    .getByRole('button', {name: /^Remove filter/});
  // To check is a tab and the search has its box, so neither is a chip.
  await expect(chips).toHaveText([
    '3 Oct 2026 – 20 Oct 2026',
    '3 categories',
    'Included in EUR totals',
    'Not categorized',
    'One recurring payment',
    'One merchant',
    'One income source',
  ]);
  await page.getByRole('button', {name: 'Remove filter: One merchant'}).click();
  await expect(page).not.toHaveURL(/merchantGroup/);
  await expect.poll(() => last(requests.list)?.has('filter[merchantGroup]')).toBe(false);
  expect(last(requests.list)?.get('filter[incomeSource]')).toBe('Example Employer');
  await expect(chips).toHaveCount(6);

  await page.setViewportSize({width: 390, height: 844});
  await expect(chips).toHaveCount(6);
  await expectNoHorizontalOverflow(page);
  await page.getByRole('button', {name: 'Clear', exact: true}).click();
  await expect(chips).toHaveCount(0);
  await expect(page).toHaveURL(/search=Example/);
  await expect(page).toHaveURL(/needsAttention=true/);
  await expect(page).not.toHaveURL(/[?&](date|categories|baseAmount|incomeSource)=/);
  await expect(page.getByRole('button', {name: 'Clear', exact: true})).toHaveCount(0);
});

test('on a phone, a row opens in a drawer a reload keeps, and To check is checked one by one with a way back', async ({
  page,
}) => {
  // The failed row has the same payee as the first one the AI could not place.
  const rows = history();
  rows[4] = {...rows[4], displayDescription: rows[1].displayDescription};
  const requests = await mockLedger(page, rows);
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/transactions');
  await expect(listRows(page)).toHaveCount(50);
  const strip = page.getByTestId('bank-transactions-summary-strip');
  await expect.poll(() => textOf(strip)).toBe('Transactions 120 Spent €1,190.00 Income +€25.00');
  await expect(page.getByRole('complementary')).toHaveCount(0);

  await page.getByTestId(`bank-transaction-row-${rows[2].id}`).getByRole('button').click();
  const sheet = page.getByRole('dialog', {name: 'Example Shop 3'});
  await expect(sheet).toBeVisible();
  await page.reload();
  await expect(sheet).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(page).not.toHaveURL(/transactionId/);

  const tab = page.getByRole('tab', {name: /^To check/});
  await tab.click();
  await expect(listRows(page)).toHaveCount(3);
  await expect.poll(() => textOf(strip)).toBe('Transactions 3 Spent €20.00 Income +€25.00');

  await page.getByRole('button', {name: 'One by one'}).click();
  const walk = page.getByTestId('to-check-one-by-one');
  const progress = walk.getByTestId('one-by-one-progress');
  await expect(progress).toHaveText('1 of 3');
  const card = walk.getByTestId('one-by-one-card');
  await expect(card.getByRole('heading', {name: 'Example Shop 2'})).toBeVisible();
  // Every category is a tile, a payment's everyday ones first; never the AI's own Needs review.
  const tiles = walk.getByRole('group', {name: 'Categories'});
  await expect(tiles.getByRole('button')).toHaveCount(BANK_TRANSACTION_CATEGORIES.length - 1);
  await expect(tiles.getByRole('button').first()).toHaveText('Housing and utilities');
  await expect(tiles.getByRole('button', {name: 'Needs review'})).toHaveCount(0);
  await expect(walk.getByRole('button', {name: 'Previous'})).toBeDisabled();
  // Skipped for now; sorting its payee's other row below settles it too.
  await walk.getByRole('button', {name: 'Skip for now'}).click();
  await expect(progress).toHaveText('2 of 3');
  await expect(card.getByRole('heading', {name: 'Example Shop 2'})).toBeVisible();

  // Picking a category asks, in a drawer over the foot of the screen, whether the payee's other row to check follows.
  // The tiles stay live under it: another tile asks about that category, the same one takes the question back, and a
  // tap anywhere else closes it. None of those saves anything.
  const groceries = tiles.getByRole('button', {name: 'Groceries'});
  const question = (category: string) =>
    page.getByRole('dialog', {name: `Also put 1 other Example Shop 2 payment in ${category}?`});
  await groceries.click();
  await expect(question('Groceries')).toBeVisible();
  await tiles.getByRole('button', {name: 'Eating out'}).click();
  await expect(question('Eating out')).toBeVisible();
  await expect(question('Groceries')).toHaveCount(0);
  await tiles.getByRole('button', {name: 'Eating out'}).click();
  await expect(question('Eating out')).toHaveCount(0);
  await groceries.click();
  await expect(question('Groceries')).toBeVisible();
  await card.getByRole('heading', {name: 'Example Shop 2'}).click();
  await expect(question('Groceries')).toHaveCount(0);
  // Escape closes only the question, and it swipes down like a drawer.
  await groceries.click();
  await expect(question('Groceries')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(question('Groceries')).toHaveCount(0);
  await expect(walk).toBeVisible();
  await groceries.click();
  await swipeDrawerDown(page, question('Groceries'));
  await expect(groceries).toHaveAttribute('aria-pressed', 'false');
  expect(requests.writes).toEqual([]);
  // Both rows leave the walk, the skipped one included.
  await groceries.click();
  await question('Groceries').getByRole('button', {name: 'All 2'}).click();
  await expect(progress).toHaveText('3 of 3');
  expect(requests.writes).toEqual([
    {id: rows[4].id, category: 'GROCERIES', applyToTransactionIds: [rows[1].id]},
  ]);

  // Previous returns to each row with the category it now has marked, the one sorted along with it too; Next leaves
  // them as they are.
  for (const position of ['2 of 3', '1 of 3']) {
    await walk.getByRole('button', {name: 'Previous'}).click();
    await expect(progress).toHaveText(position);
    await expect(card.getByRole('heading', {name: 'Example Shop 2'})).toBeVisible();
    await expect(groceries).toHaveAttribute('aria-pressed', 'true');
  }
  await walk.getByRole('button', {name: 'Next', exact: true}).click();
  await walk.getByRole('button', {name: 'Next', exact: true}).click();
  await expect(progress).toHaveText('3 of 3');
  expect(requests.writes).toHaveLength(1);

  // Money coming in leads with Money in.
  await expect(card.getByRole('heading', {name: 'Example Shop 6'})).toBeVisible();
  await expect(tiles.getByRole('button').first()).toHaveText('Income');
  await walk.getByRole('button', {name: 'Skip for now'}).click();

  await expect(walk.getByRole('heading', {name: 'All checked'})).toBeVisible();
  await expect(walk).toContainText('2 sorted · 1 skipped, still in To check');
  await walk.getByRole('button', {name: 'Back to Transactions'}).click();
  await expect(walk).toBeHidden();
  await expect(tab).toHaveText(/^To check\s*1$/);
  await expect(listRows(page)).toHaveCount(1);
  await expect(page.getByTestId(`bank-transaction-row-${rows[5].id}`)).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test('on a phone, one by one leaves a row it sent back for an AI re-check unsorted when Previous returns to it', async ({
  page,
}) => {
  const rows = history();
  rows[4] = {...rows[4], displayDescription: rows[1].displayDescription};
  const requests = await mockLedger(page, rows, {recheck: true});
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/transactions');
  await page.getByRole('tab', {name: /^To check/}).click();
  await expect(listRows(page)).toHaveCount(3);
  await page.getByRole('button', {name: 'One by one'}).click();
  const walk = page.getByTestId('to-check-one-by-one');
  const progress = walk.getByTestId('one-by-one-progress');
  const groceries = walk
    .getByRole('group', {name: 'Categories'})
    .getByRole('button', {name: 'Groceries'});
  await walk.getByRole('button', {name: 'Skip for now'}).click();
  await expect(progress).toHaveText('2 of 3');
  await groceries.click();
  await page
    .getByRole('dialog', {name: 'Let AI re-check 1 other Example Shop 2 payment?'})
    .getByRole('button', {name: 'Re-check 1'})
    .click();
  await expect(progress).toHaveText('3 of 3');
  expect(requests.writes).toEqual([
    {id: rows[4].id, category: 'GROCERIES', applyToTransactionIds: [rows[1].id]},
  ]);
  // The row it was sorted from shows Groceries; the re-checked one waits for the AI, with no category marked.
  await walk.getByRole('button', {name: 'Previous'}).click();
  await expect(progress).toHaveText('2 of 3');
  await expect(groceries).toHaveAttribute('aria-pressed', 'true');
  await walk.getByRole('button', {name: 'Previous'}).click();
  await expect(progress).toHaveText('1 of 3');
  await expect(groceries).toHaveAttribute('aria-pressed', 'false');
});

test('on a phone, a failed save from the payee question shows in the question, which stays to try again', async ({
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
  await page.getByRole('tab', {name: /^To check/}).click();
  await expect(listRows(page)).toHaveCount(3);
  await page.getByRole('button', {name: 'One by one'}).click();
  const walk = page.getByTestId('to-check-one-by-one');
  const progress = walk.getByTestId('one-by-one-progress');
  await walk
    .getByRole('group', {name: 'Categories'})
    .getByRole('button', {name: 'Groceries'})
    .click();
  const question = page.getByRole('dialog', {
    name: 'Also put 1 other Example Shop 2 payment in Groceries?',
  });
  await question.getByRole('button', {name: 'All 2'}).click();
  const failure = 'The category could not be saved. Try again.';
  await expect(question.getByRole('alert')).toHaveText(failure);
  expect(await countAfterToasts(page, page.getByText(failure))).toBe(1);
  await expect(page.getByText('Transaction category could not be saved. Try again.')).toHaveCount(
    0,
  );
  await expect(progress).toHaveText('1 of 3');

  await question.getByRole('button', {name: 'All 2'}).click();
  await expect(progress).toHaveText('3 of 3');
  expect(requests.writes).toEqual([
    {id: rows[1].id, category: 'GROCERIES', applyToTransactionIds: [rows[4].id]},
  ]);
});

test('one by one goes on past the first hundred rows to check until To check is empty', async ({
  page,
}) => {
  // 150 rows to check: 99 from one payee, then a payee of its own, then 50 from another payee.
  const rows = Array.from({length: 150}, (_, index) =>
    row(index, '2026-11-10', {
      category: 'NEEDS_REVIEW',
      displayDescription:
        index < 99 ? 'Example Bulk' : index === 99 ? 'Example Single' : 'Example Later',
    }),
  );
  await mockLedger(page, rows);
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/transactions?needsAttention=true');
  await page.getByRole('button', {name: 'One by one'}).click();
  const walk = page.getByTestId('to-check-one-by-one');
  const progress = walk.getByTestId('one-by-one-progress');
  const card = walk.getByTestId('one-by-one-card');
  await expect(progress).toHaveText('1 of 150');

  await walk.getByRole('button', {name: 'Groceries'}).click();
  await page.getByRole('button', {name: 'All 99'}).click();
  await expect(progress).toHaveText('100 of 150');
  await expect(card.getByRole('heading', {name: 'Example Single'})).toBeVisible();
  // The rows after the first hundred load once the walk reaches them; a failed load waits for Try again.
  const failed = {count: 0, failing: true};
  await page.route('**/bank-transactions?**', (route) => {
    if (!failed.failing || !route.request().url().includes('needsAttention'))
      return route.fallback();
    failed.count++;
    return fulfillJson(route, {message: 'Synthetic rate limit'}, 429);
  });
  await walk.getByRole('button', {name: 'Skip for now'}).click();
  await expect(walk.getByText("Couldn't load transactions to check")).toBeVisible();
  await expect(walk.getByRole('button', {name: 'Try again'})).toBeVisible();
  expect(failed.count).toBe(1);
  failed.failing = false;
  await walk.getByRole('button', {name: 'Try again'}).click();

  await expect(progress).toHaveText('101 of 150');
  await expect(card.getByRole('heading', {name: 'Example Later'})).toBeVisible();
  await walk.getByRole('button', {name: 'Groceries'}).click();
  await page.getByRole('button', {name: 'All 50'}).click();
  await expect(walk.getByRole('heading', {name: 'All checked'})).toBeVisible();
  await expect(walk).toContainText('149 sorted · 1 skipped, still in To check');
});

test('a later page that fails keeps the loaded rows and tries that page again', async ({page}) => {
  // The failed page is retried by the query client before Load more reports it.
  test.slow();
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

/**
 * Realistic extremes: long names, an unbreakable reference, huge amounts in several currencies, no merchant, a row to
 * check, and day and view totals in the tens of millions.
 */
const WORST_MERCHANT = 'b_00000000000000000000000000000001';
const UNCONVERTED_MERCHANT = 'b_00000000000000000000000000000002';
/** A payer the owner has only ever received money from. */
const INCOME_MERCHANT = 'b_00000000000000000000000000000003';

/**
 * The worst payee's all-time totals: nine figures over exactly one payment; the other's still converting; the payer's
 * all received.
 */
/** Wheels the details' scroller, as a person would, until the element is wholly in view. */
async function wheelIntoView(page: Page, locator: Locator) {
  const inView = () =>
    locator.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const area = element.closest('[data-radix-scroll-area-viewport]')!.getBoundingClientRect();
      return box.top >= area.top - 1 && box.bottom <= area.bottom + 1;
    });
  await expect(async () => {
    if (!(await inView())) {
      const area = await locator.evaluate((element) => {
        const box = element.closest('[data-radix-scroll-area-viewport]')!.getBoundingClientRect();
        return {
          x: box.x + box.width / 2,
          y: box.y + box.height / 2,
          below: element.getBoundingClientRect().bottom > box.bottom + 1,
        };
      });
      await page.mouse.move(area.x, area.y);
      await page.mouse.wheel(0, area.below ? 160 : -160);
    }
    expect(await inView()).toBe(true);
  }).toPass();
}

const worstMerchant = (id: string): MerchantGroup =>
  id === INCOME_MERCHANT
    ? {
        id,
        name: 'Northwind Industries Holdings Payroll',
        kind: 'BRAND',
        logoUrl: null,
        spent: '0.00',
        received: '98765432.10',
        count: 1,
        lastDate: '2026-11-10',
        baseCurrency: 'EUR',
        paid: '0.00',
        refunded: '0.00',
        paymentCount: 0,
        averagePayment: null,
        firstDate: '2026-11-10',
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
        count: 1,
        lastDate: '2026-11-10',
        baseCurrency: 'EUR',
        // The other payee's one payment has no rate yet, so it is in no total.
        paid: id === WORST_MERCHANT ? '123456789.01' : '0.00',
        refunded: '0.00',
        // Still converting, the payment is in no total yet, though it is still a payment.
        paymentCount: id === WORST_MERCHANT ? 1 : 0,
        averagePayment: '123456789.01',
        firstDate: '2026-11-10',
        excluded: {missingBaseAmount: id === WORST_MERCHANT ? 0 : 1},
        variants: [],
      };

/**
 * Twelve months with nothing until a refunded one and a nine-figure one, this month still running; without a
 * currency, as while amounts convert, the same months by their payments.
 */
const worstMerchantMonths = (baseCurrency: string | null = 'EUR'): MerchantGroupPeriods => ({
  baseCurrency,
  interval: 'month',
  periods: Array.from({length: 12}, (_, index) => {
    const month = new Date(Date.UTC(2025, 11 + index, 1)).toISOString().slice(0, 7);
    return {
      start: `${month}-01`,
      end: `${month}-28`,
      complete: index < 11,
      spent: index === 11 ? '123456789.01' : index === 10 ? '-80.00' : '0.00',
      received: index === 11 ? '98765432.10' : '0.00',
      count: index >= 10 ? 1 : 0,
    };
  }),
});

const worstCase = (): Row[] => [
  row(0, '2026-11-10', {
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
    amount: '-1234567.89',
    amountInBaseCurrency: '-108642.17',
    currency: 'SEK',
    category: 'HOUSING_AND_UTILITIES',
    bankAccountId: CLOSED_ACCOUNT.id,
    bankAccountName: CLOSED_ACCOUNT.name,
    bankAccountHidden: true,
  }),
];

/** Other rows from the worst-case payees: a long name, an unbreakable reference with a huge amount, a recheck. */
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

/** Visible amounts inside `scope` that break across lines or run out of their box. */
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

test('a payee’s history that fails to load says so once in History and loads on Try again', async ({
  page,
}) => {
  await mockLedger(page, worstCase(), {accounts: 'several'});
  let failing = true;
  await page.route(/\/merchants\/b_[0-9a-f]{32}$/, (route) =>
    failing
      ? fulfillJson(route, {statusCode: 500, message: 'Internal Server Error'}, 500)
      : fulfillJson(
          route,
          worstMerchant(new URL(route.request().url()).pathname.split('/').pop()!),
        ),
  );
  let monthsFailed = 0;
  await page.route(/\/merchants\/b_[0-9a-f]{32}\/periods\?/, (route) => {
    if (!failing) return fulfillJson(route, worstMerchantMonths());
    monthsFailed++;
    return fulfillJson(route, {statusCode: 500, message: 'Internal Server Error'}, 500);
  });
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/transactions');
  await listRows(page).first().getByRole('button').click();
  const summary = page.getByTestId('merchant-summary');
  // The totals and the months both failed, past their retries; one alert says so, and one Try again loads both.
  await expect(summary.getByRole('alert')).toHaveCount(1);
  await expect.poll(() => monthsFailed, {timeout: 15_000}).toBe(4);
  await expect(summary.getByRole('alert')).toHaveCount(1);
  await expect(summary.getByText("Couldn't load this payee's totals")).toHaveCount(1);
  failing = false;
  await summary.getByRole('button', {name: 'Try again'}).click();
  await expect(summary.getByRole('alert')).toHaveCount(0);
  await expect(summary.getByTestId('merchant-months').getByRole('listitem')).toHaveCount(12);
  await expect(summary).toContainText('€123,456,789.01 across 1 payment');
});

test('while a payee’s totals fail to load, its months wait under the one alert', async ({page}) => {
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
  const summary = page.getByTestId('merchant-summary');
  await expect(summary.getByRole('alert')).toHaveCount(1);
  expect(monthsRead).toBeGreaterThan(0);
  // Without the totals it is unknown whether the months were paid or received, so none are drawn.
  await expect(summary.getByTestId('merchant-months')).toHaveCount(0);
  await expect(summary.getByRole('status', {name: 'Loading months'})).toHaveCount(0);
});

test('past midnight into a new month, a payee’s months in History wait for the new month’s figures', async ({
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
  const summary = page.getByTestId('merchant-summary');
  const months = summary.getByTestId('merchant-months');
  await expect(months.getByRole('listitem')).toHaveCount(12);
  try {
    // The open tab's day timer turns to 1 December; November's months never stand under the new month.
    await page.clock.fastForward(60_000);
    await expect.poll(() => held.length).toBe(1);
    await expect(summary.getByRole('status', {name: 'Loading months'})).toBeVisible();
    await expect(months).toHaveCount(0);
  } finally {
    held.forEach((release) => release());
  }
  // December's own months replace November's.
  await expect(months.getByRole('listitem').last()).toHaveText('December 2026 so far: €45.00');
  await expect(months.getByRole('listitem').nth(10)).toHaveText('November 2026: €123,456,789.01');
});

test.describe('on a touch phone with a keyboard', () => {
  test.use({viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true});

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
    const search = page.getByPlaceholder('Search categories...');
    await expect(search).not.toBeFocused();
    const marked = page.locator('[cmdk-item][data-selected=true]');
    const background = () =>
      marked.evaluate((element) => getComputedStyle(element).backgroundColor);
    // Under a finger alone nothing is marked, so a scroll leaves no stray highlight.
    await expect.poll(background).toBe('rgba(0, 0, 0, 0)');
    await search.focus();
    await page.keyboard.press('ArrowDown');
    await expect.poll(background).not.toBe('rgba(0, 0, 0, 0)');
  });
});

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
    // Several accounts in one bank and currency: each row names its own account, whatever the payment's
    // currency, and so does a closed account's row.
    if (accounts === 'several') {
      await expect(account(1)).toHaveText(SAVINGS_ACCOUNT.name!);
      await expect(account(2)).toHaveText(CURRENT_ACCOUNT.name!);
      await expect(account(3)).toHaveText(CLOSED_ACCOUNT.name);
    } else await expect(account(1)).toHaveCount(0);
    lefts.push(
      Math.round((await boxOf(listRows(page).first().getByTestId('ledger-row-category'))).x),
    );
    // Every row's Category and amount start at the same x whatever its amount, and a long category is cut short in
    // its column rather than pushing past it.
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
  test(`fits the worst-case list, day totals, summary line and details at 1440, 390 and 320px in ${theme}`, async ({
    page,
  }) => {
    test.slow();
    await page.addInitScript((value) => localStorage.setItem('vite-ui-theme', value), theme);
    await mockLedger(page, worstCase(), {accounts: 'several', bulkOthers: worstCaseOthers()});
    // The months wait until the first details have shown their room kept for them.
    let releaseMonths!: () => void;
    const monthsHeld = new Promise<void>((resolve) => (releaseMonths = resolve));
    await page.route(/\/merchants\/b_[0-9a-f]{32}\/periods\?/, async (route) => {
      await monthsHeld;
      const parts = new URL(route.request().url()).pathname.split('/');
      const id = parts[parts.length - 2];
      // The payee whose payment has no rate yet has its months by count.
      await fulfillJson(
        route,
        worstMerchantMonths(id === WORST_MERCHANT || id === INCOME_MERCHANT ? 'EUR' : null),
      );
    });
    await page.route(/\/merchants\/b_[0-9a-f]{32}$/, (route) =>
      fulfillJson(route, worstMerchant(new URL(route.request().url()).pathname.split('/').pop()!)),
    );
    // A held request is let go even when an assertion fails first.
    try {
      for (const width of [1440, 390, 320]) {
        const leftOutHeights: number[] = [];
        let outflowBar = '';
        await page.setViewportSize({width, height: 900});
        await page.goto('/transactions');
        await expect(page.locator('html')).toHaveClass(new RegExp(theme));
        await expect(listRows(page)).toHaveCount(4);
        await expect(ledger(page).getByTestId('ledger-day-total')).toHaveText([
          'Day total -€12,345,678.90 · +€98,765,432.10',
          'Day total -€13,343,210.06',
        ]);
        const totals = summaryLine(page);
        await expect(totals).toContainText('€25,688,888.96');
        if (width < 1440) {
          // On a phone a row's category stays whole unless it alone is wider than the line; its account gives way, and
          // leaves the line rather than show a stub.
          const metas = await listRows(page)
            .getByTestId('ledger-row-meta')
            .evaluateAll((lines) =>
              lines.map((line) => {
                const category = line.querySelector('[data-testid="ledger-row-meta-category"]')!;
                const account = line.querySelector('[data-testid="ledger-row-meta-account"]');
                const lineBox = line.getBoundingClientRect();
                const accountBox = account?.getBoundingClientRect();
                // A category alone wider than the line fills it and is cut short; any other cut is a fault.
                const fillsLine =
                  Math.abs(category.getBoundingClientRect().right - lineBox.right) < 1;
                return {
                  categoryCut: category.scrollWidth > category.clientWidth && !fillsLine,
                  account: !accountBox
                    ? 'none'
                    : accountBox.top >= lineBox.bottom - 1
                      ? 'off the line'
                      : accountBox.width >= 64
                        ? 'shown'
                        : 'stub',
                };
              }),
            );
          expect(
            metas.filter(({categoryCut}) => categoryCut),
            `${width}px categories cut`,
          ).toEqual([]);
          expect(
            metas.filter(({account}) => account === 'stub'),
            `${width}px account stubs`,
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
        // Every row has the shared row height and tile, and its amount whole on its line.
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
          })),
        );
        expect(sizes, `${width}px`).toEqual(Array(4).fill({row: 60, tile: 36, amountFits: true}));
        // A left-out row says so under its struck-through amount, so its second line keeps the category.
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
        // It hugs its words at the amount's right edge, under a longer amount.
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
        await expect(listRows(page).nth(2).getByText('To check').first()).toBeAttached();
        expect(await brokenAmounts(page.locator('main'))).toEqual([]);
        await expectNoHorizontalOverflow(page);

        // The longest name and the widest amounts open in the rail or the sheet without spilling out, each amount
        // on one line.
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
          // The payee's history: a nine-figure total over one payment fits its group, as do its twelve months; a payer
          // is told by what came in; a payee whose totals are still converting says how many payments, without an amount.
          const summary = inspector.getByTestId('merchant-summary');
          if (index === 0) {
            await expect(summary).toContainText('€123,456,789.01 across 1 payment');
            await expect(summary).toContainText('Since Nov 10, 2026 · about €123,456,789.01 each');
            // Until its months arrive their room is kept, so nothing under them moves.
            const months = summary.getByTestId('merchant-months');
            const loading = summary.getByRole('status', {name: 'Loading months'});
            if (width === 1440) {
              const kept = (await boxOf(loading)).height;
              releaseMonths();
              await expect(months).toBeVisible();
              expect((await boxOf(months)).height).toBe(kept);
            }
            await expect(months.locator('span.flex-1')).toHaveCount(12);
            await expect(months).toContainText('This month so far');
            await expect(months.getByRole('listitem')).toHaveCount(12);
            await expect(months.getByRole('listitem').last()).toHaveText(
              'November 2026 so far: €123,456,789.01',
            );
            // A month refunded more than was paid there reads as a minus and draws no bar; the tallest month keeps
            // headroom under the round top of the scale.
            await expect(months.getByRole('listitem').nth(10)).toHaveText('October 2026: -€80.00');
            const bars = months.locator('span.flex-1');
            const [refunded, tallest, room] = await bars.evaluateAll((spans) =>
              [spans[10], spans[11], spans[11].parentElement!].map(
                (element) => element.getBoundingClientRect().height,
              ),
            );
            expect(refunded).toBe(0);
            expect(await bars.nth(10).evaluate((bar) => bar.style.height)).toBe('0%');
            expect(tallest).toBeGreaterThan(room / 2);
            expect(tallest).toBeLessThan(room - 1);
            outflowBar = await bars
              .nth(11)
              .evaluate((bar) => getComputedStyle(bar).backgroundColor);
          } else if (index === 1) {
            await expect(summary.locator('p').first()).toHaveText(
              '€98,765,432.10 received across 1 payment',
            );
            // Money in is drawn apart from money out.
            await expect(summary.getByRole('list', {name: 'Received per month'})).toHaveCount(1);
            expect(
              await summary
                .getByTestId('merchant-months')
                .locator('span.flex-1')
                .last()
                .evaluate((bar) => getComputedStyle(bar).backgroundColor),
            ).not.toBe(outflowBar);
          } else if (index === 2) {
            await expect(summary.locator('p').first()).toHaveText('1 payment');
            // Without amounts the bars count payments: the refunded month's one payment stands as tall as this
            // month's.
            const months = summary.getByTestId('merchant-months');
            await expect(months.getByRole('listitem').nth(10)).toHaveText(
              'October 2026: 1 payment',
            );
            const heights = await months
              .locator('span.flex-1')
              .evaluateAll((bars) => bars.map((bar) => bar.getBoundingClientRect().height));
            expect(heights[10]).toBeGreaterThan(0);
            expect(heights[10]).toBe(heights[11]);
          } else {
            // No payee and no series: no History group at all.
            await expect(summary).toHaveCount(0);
            await expect(
              inspector.getByRole('heading', {name: 'History', exact: true}),
            ).toBeHidden();
          }
          // Not categorized keeps its boxed icon in the field, beside the field's own arrow.
          if (index === 1) {
            const field = inspector.getByRole('combobox', {name: 'Transaction category'});
            await expect(field).toContainText('Not categorized');
            await expect(field.locator('svg:visible')).toHaveCount(2);
            // A desktop control's height; a phone's touch target.
            expect((await boxOf(field)).height, `category field at ${width}px`).toBe(
              width < 640 ? 44 : 32,
            );
          }
          if (index !== 3) {
            await wheelIntoView(page, summary);
            const [group, figures] = await Promise.all([
              boxOf(summary),
              summary
                .locator('p')
                .first()
                .evaluate((element) => element.scrollWidth <= element.clientWidth),
            ]);
            expect(group.x + group.width, `history at ${width}px`).toBeLessThanOrEqual(
              panel.x + panel.width + 1,
            );
            expect(figures).toBe(true);
          }
          // Every part opened, nothing runs past the panel: long names are cut short, the description wraps.
          for (const part of ['Bank details', 'Transfer settings']) {
            const disclosure = inspector.getByRole('button', {name: part, exact: true});
            await wheelIntoView(page, disclosure);
            await disclosure.click();
            await expect(disclosure).toHaveAttribute('aria-expanded', 'true');
          }
          const spill = await inspector.evaluate((root) => {
            const edge = root.getBoundingClientRect().right;
            return [...root.querySelectorAll('*')]
              .filter((node) => node.getBoundingClientRect().right > edge + 1)
              .map((node) => node.textContent?.slice(0, 40));
          });
          expect(spill, `${figure} at ${width}px`).toEqual([]);
          // Scrolled to the end: the rail's Close stays in its corner on a filled circle; the sheet's scrolled
          // away with the summary, since the sheet also swipes closed.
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
              await expect(close).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
            } else
              expect(closeBox.y + closeBox.height, `${width}px Close scrolled away`).toBeLessThan(
                body.y,
              );
          }
          const accountRow = inspector.getByRole('region', {name: 'Account'});
          if (index === 0)
            for (const text of [
              'Gezamenlijke rekening huishouden, vaste lasten en vakanties 2026',
              'Coöperatieve Rabobank U.A. Zakelijk Betalingsverkeer Amsterdam Zuidoost',
            ]) {
              const line = accountRow.getByText(text, {exact: true});
              expect(
                await line.evaluate((element) => element.scrollWidth > element.clientWidth),
                `${text} cut short at ${width}px`,
              ).toBe(true);
              expect((await boxOf(line)).height, `${text} on one line`).toBeLessThan(24);
            }
          // Bank details give the account's name in full, for the one cut short above.
          if (index === 0) {
            const full = inspector.locator('dd', {
              hasText: 'Gezamenlijke rekening huishouden, vaste lasten en vakanties 2026',
            });
            await expect(full).toBeVisible();
            expect(
              await full.evaluate((element) => element.scrollWidth <= element.clientWidth),
            ).toBe(true);
          }
          // A hidden account's row is out of totals with the switch off, and its line says why.
          if (index === 3)
            await expect(inspector.getByTestId('left-out-setting')).toContainText(
              'Its account is hidden from totals.',
            );
          // Leave out of totals keeps one height whether it is on or off.
          leftOutHeights.push((await boxOf(inspector.getByTestId('left-out-setting'))).height);
          await expectNoHorizontalOverflow(page);
          await page.keyboard.press('Escape');
          await expect(page).not.toHaveURL(/transactionId/);
        }

        // The left-out row's switch row is as tall as the others'.
        expect(new Set(leftOutHeights.map(Math.round)).size, `${width}px left-out rows`).toBe(1);

        // Every row picked, the longest category, and the payees' other rows: the bar and the step fit.
        if (width < 1440) {
          // Select and Done are one button the same width; in select mode Select all's box and each row's box share the
          // row's inset, 8px before the logo.
          const toggle = page.getByRole('button', {name: 'Select', exact: true});
          const selectWidth = (await boxOf(toggle)).width;
          await toggle.click();
          expect((await boxOf(page.getByRole('button', {name: 'Done'}))).width).toBeCloseTo(
            selectWidth,
            0,
          );
          const firstRow = listRows(page).first();
          const [all, box, tile] = await Promise.all([
            boxOf(page.getByRole('checkbox', {name: 'Select all 4'})),
            boxOf(firstRow.getByRole('checkbox')),
            boxOf(firstRow.getByTestId('merchant-logo-tile')),
          ]);
          expect(Math.round(box.x), `row box at ${width}px`).toBe(16);
          expect(Math.round(all.x), `Select all box at ${width}px`).toBe(16);
          expect(Math.round(tile.x - box.x - box.width), `box to logo at ${width}px`).toBe(8);
        }
        await page.getByRole('checkbox', {name: 'Select all 4'}).click();
        const bar = page.getByRole('toolbar', {name: 'Selected transactions'});
        await expect(bar).toContainText('4 selected');
        await animationsSettled(bar);
        const [barBox, mainBox] = await Promise.all([boxOf(bar), boxOf(page.locator('main'))]);
        expect(barBox.x, `bar at ${width}px`).toBeGreaterThanOrEqual(mainBox.x);
        expect(barBox.x + barBox.width).toBeLessThanOrEqual(mainBox.x + mainBox.width + 1);
        // The page's colours swapped, so the bar stands apart from the rows in either theme.
        const [barColor, pageText] = await Promise.all([
          bar.evaluate((element) => getComputedStyle(element).backgroundColor),
          page.locator('body').evaluate((element) => getComputedStyle(element).color),
        ]);
        expect(barColor, `bar colour in ${theme}`).toBe(pageText);
        // Its first and last controls sit the same distance from its edges; on a phone it spans the list. Read in one go,
        // since the list may still be widening after the rail closed.
        const insets = await bar.evaluate((element) => {
          const box = element.getBoundingClientRect();
          const main = element.closest('main')!.getBoundingClientRect();
          const buttons = [...element.querySelectorAll('button')].map((button) =>
            button.getBoundingClientRect(),
          );
          return {
            start: buttons[0].left - box.left,
            end: box.right - buttons[buttons.length - 1].right,
            left: box.left - main.left,
            right: main.right - box.right,
            // The search box starts at the page's content edge.
            gutter:
              document.querySelector('input[placeholder="Search..."]')!.getBoundingClientRect()
                .left - main.left,
          };
        });
        expect(Math.abs(insets.start - insets.end), `bar insets at ${width}px`).toBeLessThan(1);
        if (width < 1440) {
          expect(Math.abs(insets.left - insets.right), `bar centred at ${width}px`).toBeLessThan(1);
          expect(
            Math.abs(insets.left - insets.gutter),
            `bar spans the list at ${width}px`,
          ).toBeLessThan(1);
        }
        await expectNoHorizontalOverflow(page);
        await bar.getByRole('button', {name: 'Category'}).click();
        if (width >= 1440) {
          // The categories scroll under a search that stays put, in a list no taller than its cap.
          const search = page.getByPlaceholder('Search categories...');
          const list = page
            .getByTestId('category-command-scroll')
            .locator('[data-radix-scroll-area-viewport]');
          await animationsSettled(page.locator('[data-radix-popper-content-wrapper]'));
          const [searchBefore, listBox] = await Promise.all([boxOf(search), boxOf(list)]);
          expect(listBox.height).toBeLessThanOrEqual(288);
          await list.hover();
          await page.mouse.wheel(0, 2000);
          await expect.poll(() => list.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
          expect((await boxOf(search)).y).toBe(searchBefore.y);
          await search.fill('hous');
          await expect(page.getByRole('option')).toHaveText(['Housing and utilities']);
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
        await expect(step.getByRole('button', {name: 'Change all 7'})).toBeVisible();
        await expect(step).toContainText('AI picks again');
        expect(await brokenAmounts(step), `step amounts at ${width}px`).toEqual([]);
        await expectNoHorizontalOverflow(page);
        await step.getByRole('button', {name: 'Cancel'}).click();
        await expect(step).toBeHidden();
        await bar.getByRole('button', {name: 'Clear the selection'}).click();
        await expect(bar).toBeHidden();
      }
    } finally {
      releaseMonths();
    }
  });
}

test('keeps the toolbar to its rows with every filter in force, a selection and the rail at 1440, 1024, 390 and 320px', async ({
  page,
}) => {
  test.slow();
  // Every row fits the filters the mock applies (category, date, EUR amount), so the list has rows to pick and open.
  await mockLedger(
    page,
    history().map((candidate) => ({...candidate, category: 'HOUSING_AND_UTILITIES' as const})),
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
  const chipList = page.getByRole('list', {name: 'Filters in force'});
  const chips = chipList.getByRole('button', {name: /^Remove filter/});
  for (const [width, open] of [
    [1440, false],
    [1440, true],
    [1024, true],
    [390, false],
    [320, false],
  ] as const) {
    await page.setViewportSize({width, height: 900});
    await page.goto(`/transactions?${search}`);
    await expect(chips).toHaveCount(10);
    if (open) {
      await listRows(page).first().getByRole('button').first().click();
      const rail = page.getByRole('complementary', {name: 'Transaction details'});
      // Once the rail has slid in, the list beside it has narrowed.
      await expect
        .poll(async () => {
          const [list, railBox] = await Promise.all([boxOf(ledger(page)), boxOf(rail)]);
          return railBox.x >= list.x + list.width;
        })
        .toBe(true);
    }
    if (width >= 1024) {
      await page.getByRole('checkbox', {name: 'Select all 50'}).click();
      await expect(page.getByRole('button', {name: 'Select all 114 matching'})).toBeVisible();
    }
    const tops = await chips.evaluateAll((buttons) =>
      buttons.map((button) => Math.round(button.getBoundingClientRect().top)),
    );
    const scrolls = await chipList.evaluate((list) => list.scrollWidth > list.clientWidth);
    if (width === 1440) {
      // A list 28rem wide or more wraps its chips under the toolbar.
      expect(new Set(tops).size, `${width}px chip rows`).toBeLessThanOrEqual(open ? 4 : 3);
      expect(scrolls).toBe(false);
    } else {
      // A narrow list keeps them on one line that scrolls sideways.
      expect(new Set(tops).size, `${width}px chip rows`).toBe(1);
      expect(scrolls, `${width}px chips scroll`).toBe(true);
    }
    // The toolbar keeps its controls and totals on their rows, and the first transaction shows on the screen.
    if (width >= 1024) {
      const [selectAll, addFilter, totals] = await Promise.all([
        boxOf(page.getByTestId('ledger-selection-count')),
        boxOf(page.getByRole('button', {name: 'Add filter'})),
        boxOf(summaryLine(page)),
      ]);
      // At 1440px they share a row; a list the rail narrows to 1024px may wrap them, never under the chips.
      if (width === 1440)
        expect(
          Math.abs(addFilter.y - selectAll.y),
          `${width}px Add filter beside Select all`,
        ).toBeLessThan(12);
      const chipsTop = (await boxOf(chipList)).y;
      expect(Math.max(selectAll.y, addFilter.y), `${width}px toolbar above the chips`).toBeLessThan(
        chipsTop,
      );
      if (!open)
        expect(totals.y, `${width}px totals on the toolbar row`).toBeLessThan(addFilter.y + 8);
    }
    expect((await boxOf(listRows(page).first())).y, `${width}px first row`).toBeLessThan(
      width >= 1024 ? 420 : 520,
    );
    // A chip cut short shows its whole label on hover and keeps it as its name.
    const twoCategories = chips.filter({hasText: 'Housing and utilities'});
    await expect(twoCategories).toHaveAttribute(
      'title',
      'Housing and utilities, Taxes and government',
    );
    await expect(twoCategories).toHaveAccessibleName(
      'Remove filter: Housing and utilities, Taxes and government',
    );
    expect(await brokenAmounts(page.locator('main'))).toEqual([]);
    await expectNoHorizontalOverflow(page);

    // Every filter's value is cut short inside its row, and on a phone each filter's options sit straight on the
    // sheet in thumb-sized rows under a search that stays put.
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
        panel.locator('[data-radix-scroll-area-viewport]').getByPlaceholder('Search categories...'),
      ).toHaveCount(0);
    }
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
  }
});
