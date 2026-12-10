import type {Page} from '@playwright/test';
import {
  type BankTransaction,
  type RecurringSeries,
  type RecurringSeriesList,
  type RecurringSeriesLists,
} from '@wisp/contracts';

import {formatBankTransactionCompactDate} from '../../../src/features/banking/utils/formatters';
import {createAccount} from '../../data/account.data';
import {createBankTransaction} from '../../data/bank-transaction.data';
import {expect, test} from '../../fixtures';
import {
  expectFailedPageRetried,
  failLaterPages,
  fulfillJson,
  mockBankConnections,
  mockJson,
} from '../../utils/api-mocks';
import {animationsSettled, boxOf, expectNoHorizontalOverflow} from '../../utils/layout';
import {closeDetails, detail, figureOf, row, section, showView} from '../../utils/recurring';
import {countAfterToasts} from '../../utils/toasts';

// Every API call is mocked, so no seeded session is needed.
test.use({storageState: {cookies: [], origins: []}, timezoneId: 'Europe/Amsterdam'});

const GYM_KEY = 'a'.repeat(32);
const STREAMING_KEY = 'b'.repeat(32);
const ENERGY_KEY = 'c'.repeat(32);
const OLD_KEY = 'd'.repeat(32);
const SALARY_KEY = 'e'.repeat(32);
const PHONE_KEY = 'f'.repeat(32);
const INSURANCE_KEY = '9'.repeat(32);
const APP_STORE_KEY = '8'.repeat(32);

function series(overrides: Partial<RecurringSeries> & Pick<RecurringSeries, 'key' | 'name'>) {
  return {
    direction: 'EXPENSE',
    cadence: 'MONTHLY',
    amountKind: 'FIXED',
    currency: 'EUR',
    typicalAmount: '30.00',
    latestAmount: '30.00',
    monthlyEquivalent: '30.00',
    transactionCount: 6,
    firstDate: '2026-04-03',
    lastDate: '2026-09-03',
    nextExpectedDate: '2026-10-03',
    anchorDay: 3,
    status: 'ACTIVE',
    flags: [],
    priceChange: null,
    hidden: false,
    continuation: null,
    amountRange: null,
    recentPayments: [],
    category: 'ENTERTAINMENT',
    merchantLogoUrl: null,
    thisMonth: {paid: [], due: []},
    nextMonth: {paid: [], due: []},
    ...overrides,
  } satisfies RecurringSeries;
}

function listsOf(
  expenses: RecurringSeries[],
  income: RecurringSeries[] = [],
): RecurringSeriesLists {
  return {expenses: listOf(expenses), income: listOf(income)};
}

const toFixed = (amounts: (string | null)[]) =>
  (amounts.reduce((sum, amount) => sum + Math.round(Number(amount ?? 0) * 100), 0) / 100).toFixed(
    2,
  );

function listOf(entries: RecurringSeries[]): RecurringSeriesList {
  const shown = entries.map((entry) =>
    !entry.hidden && entry.status === 'ACTIVE'
      ? entry
      : {...entry, thisMonth: null, nextMonth: null},
  );
  const counted = shown.filter(({thisMonth}) => thisMonth !== null);
  const total = counted.reduce((sum, entry) => sum + Number(entry.monthlyEquivalent ?? 0), 0);
  const months = counted.map(({thisMonth}) => thisMonth!);
  return {
    // Shown before hidden, as the API sorts them.
    series: [...shown].sort((a, b) => Number(a.hidden) - Number(b.hidden)),
    monthlyTotal: total.toFixed(2),
    unconvertedCount: counted.filter(({monthlyEquivalent}) => monthlyEquivalent === null).length,
    thisMonth: {
      month: '2026-10',
      paid: toFixed(months.flatMap(({paid}) => paid.map(({amount}) => amount))),
      remaining: toFixed(months.flatMap(({due}) => due.map(({amount}) => amount))),
    },
    nextMonth: {
      month: '2026-11',
      remaining: toFixed(
        counted.flatMap(({nextMonth}) => nextMonth!.due.map(({amount}) => amount)),
      ),
    },
    baseCurrency: 'EUR',
  };
}

async function mockRecurring(page: Page) {
  const state = {
    expenses: [
      series({
        key: GYM_KEY,
        name: 'Example Gym',
        cadence: 'FOUR_WEEKLY',
        anchorDay: null,
        typicalAmount: '24.00',
        latestAmount: '24.00',
        monthlyEquivalent: '26.00',
        firstDate: '2026-04-17',
        lastDate: '2026-10-02',
        nextExpectedDate: '2026-10-30',
        // Paid early in the month, and due again before it ends.
        thisMonth: {
          paid: [{date: '2026-10-02', amount: '24.00'}],
          due: [{date: '2026-10-30', amount: '24.00', late: false}],
        },
      }),
      series({
        key: STREAMING_KEY,
        name: 'Example Streaming',
        typicalAmount: '14.99',
        latestAmount: '14.99',
        monthlyEquivalent: '14.99',
        lastDate: '2026-10-03',
        nextExpectedDate: '2026-11-03',
        priceChange: {amount: '2.00', since: '2026-08-03'},
        thisMonth: {paid: [{date: '2026-10-03', amount: '14.99'}], due: []},
      }),
      series({
        key: ENERGY_KEY,
        name: 'Example Energy',
        amountKind: 'VARIABLE',
        typicalAmount: '78.50',
        latestAmount: '160.00',
        monthlyEquivalent: '85.00',
        nextExpectedDate: '2026-10-05',
        anchorDay: 5,
        amountRange: {low: '48.00', high: '160.00'},
        recentPayments: [
          {date: '2026-04-05', amount: '61.00'},
          {date: '2026-05-05', amount: '95.00'},
          {date: '2026-06-05', amount: '48.00'},
          {date: '2026-07-05', amount: '80.00'},
          {date: '2026-08-05', amount: '77.00'},
          {date: '2026-09-05', amount: '160.00'},
        ],
        flags: ['LATE', 'HIGHER_THAN_USUAL'],
        thisMonth: {paid: [], due: [{date: '2026-10-05', amount: '78.50', late: true}]},
      }),
      series({key: OLD_KEY, name: 'Example Old Plan', status: 'ENDED', lastDate: '2026-03-03'}),
      series({
        key: PHONE_KEY,
        name: 'Example Phone',
        typicalAmount: '5.50',
        latestAmount: '5.50',
        monthlyEquivalent: '5.50',
        nextExpectedDate: '2026-10-23',
        anchorDay: 23,
        priceChange: {amount: '-3.50', since: '2026-01-23'},
        thisMonth: {paid: [], due: [{date: '2026-10-23', amount: '5.50', late: false}]},
      }),
      series({
        // Billed in dollars: this month's amount is in euros, so each group adds up.
        key: APP_STORE_KEY,
        name: 'Example App Store',
        category: 'SERVICES',
        currency: 'USD',
        typicalAmount: '9.99',
        latestAmount: '9.99',
        monthlyEquivalent: '9.19',
        nextExpectedDate: '2026-10-27',
        anchorDay: 27,
        thisMonth: {paid: [], due: [{date: '2026-10-27', amount: '9.19', late: false}]},
      }),
      series({
        key: INSURANCE_KEY,
        name: 'Example Insurance',
        cadence: 'YEARLY',
        typicalAmount: '120.00',
        latestAmount: '120.00',
        monthlyEquivalent: '10.00',
        firstDate: '2025-03-10',
        lastDate: '2026-03-10',
        nextExpectedDate: '2027-03-10',
        anchorDay: 10,
      }),
    ] as RecurringSeries[],
    income: [
      series({
        key: SALARY_KEY,
        name: 'Example Employer',
        direction: 'INCOME',
        typicalAmount: '2500.00',
        latestAmount: '2500.00',
        monthlyEquivalent: '2500.00',
        nextExpectedDate: '2026-10-25',
        anchorDay: 25,
        thisMonth: {paid: [], due: [{date: '2026-10-25', amount: '2500.00', late: false}]},
      }),
    ] as RecurringSeries[],
    writes: [] as Array<{key: string; hidden?: boolean; linked?: boolean}>,
    listReads: [] as string[],
  };
  await mockJson(
    page,
    '**/accounts/me',
    createAccount({
      id: '00000000-0000-4000-8000-000000000300',
      name: 'Alex Example',
      email: 'user@example.com',
    }),
  );
  await mockBankConnections(page, () => []);
  // A series' detail reads its payments; specs that check them register their own answer.
  await page.route('**/bank-transactions?**', (route) =>
    ['fetch', 'xhr'].includes(route.request().resourceType())
      ? fulfillJson(route, {transactions: [], total: 0})
      : route.continue(),
  );
  await page.route('**/recurring-series?**', (route) => {
    state.listReads.push(new URL(route.request().url()).search);
    return fulfillJson(route, listsOf(state.expenses, state.income));
  });
  await page.route('**/recurring-series/*/hidden', (route) => {
    const parts = route.request().url().split('/');
    const key = parts[parts.length - 2];
    const {hidden} = route.request().postDataJSON() as {hidden: boolean};
    state.writes.push({key, hidden});
    const hide = (entry: RecurringSeries) => (entry.key === key ? {...entry, hidden} : entry);
    state.expenses = state.expenses.map(hide);
    state.income = state.income.map(hide);
    return route.fulfill({status: 204});
  });
  return state;
}

/** Synthetic source rows returned by the drill endpoint, not input to a browser-side detector. */
function payment(
  index: number,
  fields: Pick<
    BankTransaction,
    'bookingDate' | 'displayDescription' | 'amount' | 'bankAccountAlias'
  >,
): BankTransaction {
  return createBankTransaction({
    id: `00000000-0000-4000-8000-${String(400 + index).padStart(12, '0')}`,
    transactionDate: fields.bookingDate,
    valueDate: fields.bookingDate,
    description: fields.displayDescription ?? null,
    counterpartyName: fields.displayDescription ?? null,
    currency: 'EUR',
    creditDebitIndicator: 'DBIT',
    direction: 'EXPENSE',
    transactionType: 'DIRECT_DEBIT',
    transactionStatus: 'BOOK',
    bankName: 'Example Bank',
    bankCountry: 'NL',
    bankAccountName: 'Example Account',
    category: 'ENTERTAINMENT',
    categoryStatus: 'COMPLETED',
    categorySource: 'MANUAL',
    categoryConfidence: null,
    cashFlowTreatment: 'EXPENSE',
    ...fields,
  });
}

const monthLabels = (page: Page) => detail(page).locator('.recharts-xAxis-tick-labels text');

async function openSeries(page: Page, key: string) {
  // A series paid in full this month is listed only under the folded Paid section.
  const paid = page.getByRole('button', {name: /^Paid in /, expanded: false});
  if ((await row(page, key).count()) === 0 && (await paid.count()) > 0) await paid.click();
  await row(page, key).first().getByRole('button').click();
  await expect(detail(page)).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`[?&]series=${key}`));
}

async function expectToastStyle(page: Page, action: string, width: number) {
  const toast = page.locator('[data-sonner-toast]').filter({hasText: action}).last();
  const style = await toast.evaluate((element) => {
    const button = element.querySelector('[data-button]')!;
    return {
      font: getComputedStyle(element).fontFamily.split(',')[0].replace(/"/g, ''),
      size: getComputedStyle(element).fontSize,
      radius: getComputedStyle(element).borderRadius,
      buttonSize: getComputedStyle(button).fontSize,
      buttonHeight: button.getBoundingClientRect().height,
    };
  });
  expect(style).toEqual({
    font: 'Inter Variable',
    size: '14px',
    radius: '6px',
    buttonSize: '13px',
    buttonHeight: width < 640 ? 44 : 32,
  });
}

async function expectFactsOnTwoLines(page: Page) {
  const facts = detail(page).getByTestId('recurring-fact');
  await expect(facts).toHaveCount(4);
  for (const fact of await facts.all()) {
    const {lines, cut} = await fact.evaluate((element) => {
      const tops = new Set<number>();
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const rect of range.getClientRects()) tops.add(Math.round(rect.top));
      }
      const cut = [...element.children].some((child) => child.scrollWidth > child.clientWidth);
      return {lines: tops.size, cut};
    });
    expect({lines, cut}, await fact.innerText()).toEqual({lines: 2, cut: false});
  }
}

for (const viewport of [
  {width: 1280, height: 800},
  {width: 390, height: 844},
]) {
  const wide = viewport.width >= 1024;

  // The seeded flow (recurring-month.spec.ts) covers the headline, the strip, the sections and hiding. These are the
  // cases its seed has no room for: a bill paid and still due, price hints, a yearly bill, ended and hidden series.
  test(`puts a bill paid and still due in both places, hints at price changes and folds ended and hidden series at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.clock.setFixedTime(new Date('2026-10-15T10:00:00Z'));
    const state = await mockRecurring(page);
    await page.goto('/recurring');

    await expect(page.getByRole('heading', {name: 'Recurring', level: 1})).toBeVisible();
    await expect(figureOf(page)).toHaveText(
      'Left to pay in October€117.19€38.99 paid of €156.18 · +€2,500.00 income to come',
    );
    expect(state.listReads).toHaveLength(1);

    await expect(section(page, 'Late')).toContainText('Late-€78.50');
    await expect(row(section(page, 'Late'), ENERGY_KEY)).toContainText(
      'Expected 5 Oct · 10 days late',
    );
    await expect(row(section(page, 'Late'), ENERGY_KEY)).toContainText('about €79');
    await expect(row(section(page, 'Friday 23 October'), PHONE_KEY)).toContainText(
      '−€3.50 since Jan',
    );
    await expect(row(section(page, 'Tuesday 27 October'), APP_STORE_KEY)).toContainText('€9.19');
    // Paid early in the month and due again before it ends, the gym is due on its day and in Paid.
    await expect(row(section(page, 'Friday 30 October'), GYM_KEY)).toContainText('Every 4 weeks');
    await page.getByRole('button', {name: /^Paid in October/}).click();
    await expect(section(page, 'Paid in October').getByTestId(/^recurring-series-/)).toHaveText([
      /Example Streaming.*Paid 3 Oct.*€14\.99/,
      /Example Gym.*Paid 2 Oct.*€24\.00/,
    ]);
    await expect(section(page, 'Sunday 25 October')).toContainText('+€2,500.00');
    await expect(row(section(page, 'March 2027'), INSURANCE_KEY)).toContainText('Yearly · 10 Mar');
    await expect(row(section(page, 'March 2027'), INSURANCE_KEY)).toContainText('€10.00 a month');
    // Wide lists give the rhythm and category their own columns; narrow ones put the rhythm under the name.
    const paidRow = row(section(page, 'Paid in October'), GYM_KEY);
    const [rowBox, tileBox] = await Promise.all([
      boxOf(paidRow.getByRole('button')),
      boxOf(paidRow.getByTestId('merchant-logo-tile')),
    ]);
    expect({row: rowBox.height, tile: [tileBox.width, tileBox.height]}).toEqual(
      wide ? {row: 44, tile: [24, 24]} : {row: 60, tile: [36, 36]},
    );
    await expectNoHorizontalOverflow(page);

    await row(section(page, 'Late'), ENERGY_KEY).getByRole('button').click();
    await expect(page).toHaveURL(new RegExp(`[?&]series=${ENERGY_KEY}`));
    await expect(page.getByRole('dialog')).toHaveCount(wide ? 0 : 1);
    await expect(detail(page)).toContainText('Usually about€79');
    await expect(detail(page)).toContainText('A year, about€1,020');
    await expectFactsOnTwoLines(page);
    await expect(detail(page)).toContainText('Last payment €160.00, pricier than usual');
    await expect(detail(page).getByRole('list', {name: 'Payment status'})).toContainText(
      'OctLateDue 5 Oct',
    );
    await expectNoHorizontalOverflow(page);
    await closeDetails(page);

    await showView(page, 'All');
    await expect(row(page, STREAMING_KEY)).toContainText('+€2.00 since Aug');
    await expect(row(page, ENERGY_KEY)).toContainText('Higher than usual');
    await expect(row(page, GYM_KEY)).toContainText('€26.00');
    await expect(row(page, GYM_KEY)).toContainText('€24.00 each');
    await expect(row(page, OLD_KEY)).toBeHidden();
    await page.getByRole('button', {name: 'Show 1 ended'}).click();
    await expect(row(section(page, 'Ended'), OLD_KEY)).toContainText(
      'Monthly · last paid 3 Mar 2026',
    );
    await expectNoHorizontalOverflow(page);

    // A four-weekly bill costs thirteen payments a year: twelve of its monthly contribution.
    await openSeries(page, GYM_KEY);
    await expect(detail(page)).toContainText('A year€312');
    await detail(page).getByRole('button', {name: 'Not recurring'}).click();
    await expectToastStyle(page, 'Undo', viewport.width);
    await closeDetails(page);
    await expect(figureOf(page)).toHaveText('Bills cost about€124.68a month, €1,496.16 a year');
    // The ended and hidden lists stay open once shown; the gym is listed only under Hidden now.
    await expect(row(page, GYM_KEY)).toHaveCount(1);
    await expect(row(section(page, 'Hidden'), GYM_KEY)).toBeVisible();
    await openSeries(page, GYM_KEY);
    await detail(page).getByRole('button', {name: 'Count as recurring again'}).click();
    await expect(detail(page).getByRole('button', {name: 'Not recurring'})).toBeVisible();
    await closeDetails(page);
    await expect(figureOf(page)).toHaveText('Bills cost about€150.68a month, €1,808.16 a year');

    expect(state.writes).toEqual([
      {key: GYM_KEY, hidden: true},
      {key: GYM_KEY, hidden: false},
    ]);
  });

  test(`shows a joined history and unlinks it with undo at ${viewport.width}px`, async ({page}) => {
    await page.setViewportSize(viewport);
    const state = await mockRecurring(page);
    const previousKey = 'e5'.repeat(16);
    const currentKey = 'f6'.repeat(16);
    // The joined series has its own key, which undo must keep using after the split.
    const joinedKey = 'a7'.repeat(16);
    const previous = series({
      key: previousKey,
      name: 'Example Motion Ltd',
      status: 'ENDED',
      transactionCount: 3,
      firstDate: '2026-01-11',
      lastDate: '2026-03-11',
      typicalAmount: '24.00',
      monthlyEquivalent: '24.00',
    });
    const current = series({
      key: currentKey,
      name: 'Example Motion Exampletown',
      transactionCount: 4,
      firstDate: '2026-07-12',
      typicalAmount: '25.00',
      monthlyEquivalent: '25.00',
    });
    const joined = series({
      ...current,
      key: joinedKey,
      transactionCount: 7,
      firstDate: '2026-01-11',
      continuation: {
        previousName: 'Example Motion Ltd',
        previousFirstDate: '2026-01-11',
        previousLastDate: '2026-03-11',
        linked: true,
      },
    });
    const apart = series({...current, continuation: {...joined.continuation!, linked: false}});
    // Another account's bill already kept apart from the same earlier history: unlinking still opens the new one.
    const sibling = series({...apart, key: 'b9'.repeat(16), name: 'Example Motion Othertown'});
    state.expenses = [sibling, joined];
    const writes: Array<{key: string; linked: boolean}> = [];
    await page.route('**/recurring-series/*/continuation', (route) => {
      const parts = route.request().url().split('/');
      const key = parts[parts.length - 2];
      const {linked} = route.request().postDataJSON() as {linked: boolean};
      writes.push({key, linked});
      state.expenses = linked ? [sibling, joined] : [sibling, apart, previous];
      return route.fulfill({status: 204});
    });
    await page.goto('/recurring');

    await expect(row(page, joinedKey)).toContainText('Example Motion Exampletown');
    await openSeries(page, joinedKey);
    await expect(detail(page)).toContainText('Joined with Example Motion Ltd, Jan–Mar 2026');
    await expect(detail(page)).toContainText('7 payments');
    await expectNoHorizontalOverflow(page);

    // The details stay open on the series the change made, with focus on the same row.
    const unlink = detail(page).getByRole('button', {
      name: /^Unlink earlier payments Joined with Example Motion Ltd/,
    });
    const link = detail(page).getByRole('button', {
      name: /^Link earlier payments Kept apart from Example Motion Ltd/,
    });
    await unlink.click();
    await expect(page.getByText('Unlinked from Example Motion Ltd.')).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`[?&]series=${currentKey}`));
    await expect(detail(page)).toContainText('Kept apart from Example Motion Ltd, Jan–Mar 2026');
    await expect(detail(page)).toContainText('4 payments');
    await expect(link).toBeFocused();
    await expect(row(page, currentKey)).toBeVisible();
    await page.getByRole('button', {name: 'Undo'}).click();
    await expect(page).toHaveURL(new RegExp(`[?&]series=${joinedKey}`));
    await expect(detail(page)).toContainText('Joined with Example Motion Ltd, Jan–Mar 2026');
    await expect(row(page, joinedKey)).toBeVisible();

    await unlink.click();
    await expect(link).toBeVisible();
    await link.click();
    await expect(page.getByText('Linked with Example Motion Ltd again.').last()).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`[?&]series=${joinedKey}`));
    await expect(unlink).toBeFocused();

    // An open bill that leaves the list for another reason closes its details, never opening a bill listed before.
    await page.route('**/recurring-series/*/hidden', (route) => {
      state.expenses = [sibling];
      return route.fulfill({status: 204});
    });
    await detail(page)
      .getByRole('button', {name: /^Not recurring/})
      .click();
    await expect(page).not.toHaveURL(/[?&]series=/);
    await expect(detail(page)).toBeHidden();

    expect(writes).toEqual([
      {key: joinedKey, linked: false},
      {key: joinedKey, linked: true},
      {key: joinedKey, linked: false},
      {key: currentKey, linked: true},
    ]);
  });
}

test('says it is saving, then that hiding could not be saved', async ({page}) => {
  await mockRecurring(page);
  let answer!: () => void;
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route('**/recurring-series/*/hidden', async (route) => {
    await held;
    return fulfillJson(route, {statusCode: 404, message: 'Recurring payment not found.'}, 404);
  });
  await page.goto('/recurring');
  await openSeries(page, GYM_KEY);
  const hide = detail(page).getByRole('button', {name: 'Not recurring'});
  await hide.click();
  try {
    await expect(hide).toContainText('Saving…');
  } finally {
    answer();
  }
  const failed = page.getByText("Couldn't hide this recurring payment. Try again.");
  await expect(failed).toBeVisible();
  expect(await countAfterToasts(page, failed)).toBe(1);
  await expect(hide).toContainText('Leave it out of your bills and totals');
  await expect(hide).toBeEnabled();
});

test('shows a payment with no converted amount at its own price and leaves it out of the figures', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-10-15T10:00:00Z'));
  const state = await mockRecurring(page);
  state.expenses = [
    series({
      key: STREAMING_KEY,
      name: 'Example Streaming',
      thisMonth: {paid: [{date: '2026-10-03', amount: '30.00'}], due: []},
    }),
    series({
      key: APP_STORE_KEY,
      name: 'Example App Store',
      currency: 'USD',
      typicalAmount: '9.99',
      latestAmount: '9.99',
      monthlyEquivalent: null,
      nextExpectedDate: '2026-10-27',
      anchorDay: 27,
      thisMonth: {paid: [], due: [{date: '2026-10-27', amount: null, late: false}]},
    }),
    series({
      key: 'f3'.repeat(16),
      name: 'Example Hosting',
      currency: 'USD',
      typicalAmount: '5.00',
      latestAmount: '5.00',
      monthlyEquivalent: null,
      nextExpectedDate: '2026-10-05',
      anchorDay: 5,
      flags: ['LATE'],
      thisMonth: {paid: [], due: [{date: '2026-10-05', amount: null, late: true}]},
    }),
  ];
  state.income = [
    series({
      key: SALARY_KEY,
      name: 'Example Employer',
      direction: 'INCOME',
      currency: 'USD',
      monthlyEquivalent: null,
      thisMonth: {paid: [{date: '2026-10-01', amount: null}], due: []},
    }),
    series({
      key: INSURANCE_KEY,
      name: 'Example Rentals',
      direction: 'INCOME',
      typicalAmount: '100.00',
      monthlyEquivalent: '100.00',
      thisMonth: {paid: [], due: [{date: '2026-10-20', amount: '100.00', late: false}]},
    }),
  ];
  await page.goto('/recurring');
  await expect(figureOf(page)).toHaveText(
    'Left to pay in October€0.00€30.00 paid of €30.00 · +€100.00 income to come',
  );
  await expect(
    page.getByText('3 more are left out of the figures until their payments are converted.'),
  ).toBeVisible();
  // Not converted yet, its own price is the amount, once.
  await expect(row(section(page, 'Tuesday 27 October'), APP_STORE_KEY)).toContainText('$9.99');
  await expect(row(section(page, 'Tuesday 27 October'), APP_STORE_KEY)).not.toContainText('€');
  await expect(row(section(page, 'Late'), {name: 'Example Hosting'})).toContainText('$5.00');
  // Nothing goes out on its day, so its bar stays flat while it can still be tapped.
  await expect(page.getByTestId('recurring-day-2026-10-27')).toHaveAttribute('data-kind', 'coming');
});

// The API owns consolidation and eligibility; this only verifies consumption of its DTOs.
test('drills recurring series through to exactly their payments', async ({page}) => {
  // Four histories opened and drilled one after another, then one again on a phone.
  test.slow();
  await page.clock.setFixedTime(new Date('2026-10-15T10:00:00Z'));
  const state = await mockRecurring(page);
  const cloudKey = 'a1'.repeat(16);
  const weeklyKey = 'd4'.repeat(16);
  const yearlyKey = 'b8'.repeat(16);
  const longKey = 'e5'.repeat(16);
  const gapsKey = 'c7'.repeat(16);
  const lateKey = 'f6'.repeat(16);
  const histories = [
    {
      // Due on the 31st, or the last day of a shorter month: September's payment was taken on
      // 1 October and December's two weeks late, on 14 January.
      entry: series({
        key: cloudKey,
        name: 'Example Cloud',
        typicalAmount: '24.00',
        latestAmount: '24.00',
        monthlyEquivalent: '24.00',
        firstDate: '2025-08-31',
        lastDate: '2026-01-31',
        nextExpectedDate: '2026-02-28',
        anchorDay: 31,
      }),
      year: '€288',
      months: ['Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan'],
      payments: [
        '2025-08-31',
        '2025-10-01',
        '2025-10-31',
        '2025-11-30',
        '2026-01-14',
        '2026-01-31',
      ].map((bookingDate, index) =>
        payment(index, {
          bookingDate,
          displayDescription: index < 3 ? 'Example Cloud' : 'Example Cloud Billing',
          amount: '-24.00',
          bankAccountAlias: index < 3 ? 'Example Original Account' : 'Example Current Account',
        }),
      ),
    },
    {
      entry: series({
        key: weeklyKey,
        name: 'Example Weekly Bill',
        cadence: 'WEEKLY',
        anchorDay: null,
        typicalAmount: '12.00',
        latestAmount: '12.00',
        monthlyEquivalent: '52.00',
        transactionCount: 3,
      }),
      year: '€624',
      // Three payments in one month: one label.
      months: ['Sep'],
      payments: ['01', '08', '15'].map((day, index) =>
        payment(30 + index, {
          bookingDate: `2026-09-${day}`,
          displayDescription: 'Example Weekly Bill',
          amount: '-12.00',
          bankAccountAlias: 'Example Current Account',
        }),
      ),
    },
    {
      // September's payment came two weeks late, on 6 October: too late to pay September, so it pays October.
      entry: series({
        key: lateKey,
        name: 'Example Parking',
        typicalAmount: '5.00',
        latestAmount: '5.00',
        monthlyEquivalent: '5.00',
        firstDate: '2026-07-22',
        lastDate: '2026-10-06',
        nextExpectedDate: '2026-11-22',
        anchorDay: 22,
        transactionCount: 3,
        thisMonth: {paid: [{date: '2026-10-06', amount: '5.00'}], due: []},
      }),
      year: '€60',
      months: ['Jul', 'Aug', 'Sep'],
      payments: ['2026-07-22', '2026-08-22', '2026-10-06'].map((bookingDate, index) =>
        payment(40 + index, {
          bookingDate,
          displayDescription: 'Example Parking',
          amount: '-5.00',
          bankAccountAlias: 'Example Current Account',
        }),
      ),
    },
    {
      entry: state.expenses.find(({key}) => key === GYM_KEY)!,
      year: '€312',
      months: ['Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep'],
      payments: [
        '2026-04-17',
        '2026-05-15',
        '2026-06-12',
        '2026-07-10',
        '2026-08-07',
        '2026-09-04',
      ].map((bookingDate, index) =>
        payment(40 + index, {
          bookingDate,
          displayDescription: 'Example Gym',
          amount: '-24.00',
          bankAccountAlias: 'Example Current Account',
        }),
      ),
    },
    {
      // More payments than one page of the details list.
      entry: series({
        key: longKey,
        name: 'Example Insurance',
        typicalAmount: '9.00',
        monthlyEquivalent: '9.00',
        transactionCount: 25,
        firstDate: '2024-10-03',
      }),
      year: '€108',
      months: ['Dec', 'Feb', 'Apr', 'Jun', 'Aug', 'Oct'],
      payments: Array.from({length: 25}, (_, index) => {
        const month = new Date(Date.UTC(2024, 9 + index, 3)).toISOString().slice(0, 10);
        return payment(50 + index, {
          bookingDate: month,
          displayDescription: 'Example Insurance',
          amount: '-9.00',
          bankAccountAlias: 'Example Current Account',
        });
      }),
    },
  ];
  histories.push({
    // Twelve payments over more than a year: labels carry their year, so fewer fit.
    entry: series({
      key: gapsKey,
      name: 'Example Video',
      typicalAmount: '8.99',
      monthlyEquivalent: '8.99',
      transactionCount: 12,
      firstDate: '2025-07-10',
      lastDate: '2026-09-10',
      nextExpectedDate: '2026-10-10',
      anchorDay: 10,
      flags: ['LATE'],
      thisMonth: {paid: [], due: [{date: '2026-10-10', amount: '8.99', late: true}]},
    }),
    year: '€108',
    months: ['Oct 25', 'Mar 26', 'Jun 26', 'Sep 26'],
    payments: [
      '2025-07',
      '2025-08',
      '2025-10',
      ...Array.from({length: 9}, (_, at) => `2026-0${at + 1}`),
    ].map((month, index) =>
      payment(90 + index, {
        bookingDate: `${month}-10`,
        displayDescription: 'Example Video',
        amount: '-8.99',
        bankAccountAlias: 'Example Current Account',
      }),
    ),
  });
  histories.push({
    // Over more than a year, each month carries its year.
    entry: series({
      key: yearlyKey,
      name: 'Example Domain',
      cadence: 'YEARLY',
      typicalAmount: '12.00',
      latestAmount: '12.00',
      monthlyEquivalent: '1.00',
      transactionCount: 3,
      firstDate: '2024-01-10',
      lastDate: '2026-01-10',
      nextExpectedDate: '2027-01-10',
      anchorDay: 10,
    }),
    year: '€12',
    months: ['Jan 24', 'Jan 25', 'Jan 26'],
    // 2025's renewal was taken early, at the end of December 2024.
    payments: ['2024-01-10', '2024-12-30', '2026-01-10'].map((bookingDate, index) =>
      payment(80 + index, {
        bookingDate,
        displayDescription: 'Example Domain',
        amount: '-12.00',
        bankAccountAlias: 'Example Current Account',
      }),
    ),
  });
  state.expenses = histories.map(({entry}) => entry);
  // Last, this and next month, quarter or year, from the payments made and the dates still expected.
  const statuses: Record<string, string[]> = {
    [GYM_KEY]: ['SepPaid4 Sep', 'OctTo pay1 of 2 paid', 'NovTo pay27 Nov'],
    [gapsKey]: ['SepPaid10 Sep', 'OctLateDue 10 Oct', 'NovTo pay10 Nov'],
    [yearlyKey]: ['2025Paid30 Dec', '2026Paid10 Jan', '2027To pay10 Jan'],
    // Due on the 31st, its next payment falls on the 28th, and later ones keep that day as the API projects them.
    [cloudKey]: ['SepNo payment', 'OctNo payment', 'NovTo pay28 Nov'],
    [lateKey]: ['SepNo payment', 'OctPaid6 Oct', 'NovTo pay22 Nov'],
  };
  const drillKeys: Array<string | null> = [];
  await page.route('**/bank-transactions?**', (route) => {
    if (!['fetch', 'xhr'].includes(route.request().resourceType())) return route.continue();
    const url = new URL(route.request().url());
    // The API accepts only these page sizes.
    if (
      !['5', '10', '20', '30', '40', '50', '100'].includes(
        url.searchParams.get('pagination[pageSize]')!,
      )
    )
      return fulfillJson(route, {statusCode: 400, message: ['pageSize must be valid']}, 400);
    const key = url.searchParams.get('filter[recurringSeriesKey]');
    drillKeys.push(key);
    const payments = [
      ...(histories.find(({entry}) => entry.key === key)?.payments ?? []),
    ].reverse();
    const size = Number(url.searchParams.get('pagination[pageSize]'));
    const start = Number(url.searchParams.get('pagination[pageIndex]')) * size;
    return fulfillJson(route, {
      transactions: payments.slice(start, start + size),
      total: payments.length,
    });
  });
  await page.goto('/recurring');
  await expect(row(page, weeklyKey)).toContainText('Weekly');
  await expect(row(page, weeklyKey)).toContainText('€52.00 a month');

  for (const {entry, payments, year, months} of histories) {
    await openSeries(page, entry.key);
    await expect(detail(page)).toContainText(`A year${year}`);
    if (statuses[entry.key])
      await expect(
        detail(page).getByRole('list', {name: 'Payment status'}).getByRole('listitem'),
      ).toHaveText(statuses[entry.key]);
    await expect(
      detail(page).getByRole('img', {
        name: new RegExp(`^${Math.min(payments.length, 12)} payments from`),
      }),
    ).toBeVisible();
    await expect(monthLabels(page)).toHaveText(months);
    // Labels stay apart and inside the chart, which cuts off anything past its edges.
    await animationsSettled(detail(page));
    const labels = await Promise.all((await monthLabels(page).all()).map(boxOf));
    const chart = await boxOf(detail(page).locator('svg.recharts-surface'));
    for (const [at, box] of labels.slice(1).entries())
      expect(box.x).toBeGreaterThan(labels[at].x + labels[at].width);
    expect(labels[0].x).toBeGreaterThanOrEqual(chart.x);
    expect(labels[labels.length - 1].x + labels[labels.length - 1].width).toBeLessThanOrEqual(
      chart.x + chart.width,
    );
    const list = detail(page).getByRole('list', {name: `Payments to ${entry.name}`});
    const newest = payments[payments.length - 1];
    await expect(list.getByRole('listitem').first()).toContainText(
      formatBankTransactionCompactDate(newest.bookingDate),
    );
    if (payments.length > 20) {
      await expect(list.getByRole('listitem')).toHaveCount(20);
      await detail(page).getByRole('button', {name: 'Load more'}).click();
    }
    await expect(list.getByRole('listitem')).toHaveCount(payments.length);
    const shownIds = await list
      .getByRole('listitem')
      .evaluateAll((items) => items.map((item) => item.getAttribute('data-transaction-id')));
    expect(new Set(shownIds).size).toBe(payments.length);
    await expect(detail(page).getByRole('button', {name: 'Load more'})).toBeHidden();
    await expect(list.getByRole('listitem').last()).toContainText(
      formatBankTransactionCompactDate(payments[0].bookingDate),
    );
    if (payments.length > 20) {
      let answer = () => {};
      const answered = new Promise<void>((resolve) => (answer = resolve));
      await page.route(`**/bank-transactions/${payments[0].id}`, async (route) => {
        await answered;
        await fulfillJson(route, payments[0]);
      });
      // A payment opens inside the panel with the row already loaded, and Back returns to the series at that row.
      const oldest = list.getByRole('listitem').last().getByRole('link');
      await oldest.click();
      await expect(page).toHaveURL(new RegExp(`[?&]series=${entry.key}`));
      await expect(page).toHaveURL(new RegExp(`[?&]payment=${payments[0].id}`));
      try {
        await expect(page.getByTestId('bank-transaction-inspector-body')).toContainText('-€9.00');
      } finally {
        answer();
      }
      await page.getByRole('button', {name: 'Back to recurring payment'}).click();
      await expect(page).not.toHaveURL(/[?&]payment=/);
      await expect(detail(page)).toBeVisible();
      await expect(oldest).toBeFocused();
      // The open payment is in the address, so a reload shows it again.
      await oldest.click();
      await page.reload();
      await expect(page.getByTestId('bank-transaction-inspector-body')).toContainText('-€9.00');
      await page.getByRole('button', {name: 'Back to recurring payment'}).click();
      await expect(detail(page)).toBeVisible();
      // An address naming no payment opens the series.
      await page.goto(`/recurring?series=${entry.key}&payment=totals`);
      await expect(detail(page)).toBeVisible();
      await expect(page).not.toHaveURL(/[?&]payment=/);
    }
    await detail(page).getByRole('link', {name: 'Open in Transactions', exact: true}).click();
    await expect(page).toHaveURL(new RegExp(`recurringSeriesKey=${entry.key}`));
    await expect.poll(() => drillKeys[drillKeys.length - 1]).toBe(entry.key);
    const transactionRows = page.getByTestId(/^bank-transaction-row-/);
    // The Transactions page shows its own first page of fifty: every payment here.
    await expect(transactionRows).toHaveCount(payments.length);
    for (const source of payments) {
      await expect(page.getByTestId(`bank-transaction-row-${source.id}`)).toBeVisible();
    }
    await page.goBack();
    await expect(detail(page)).toContainText(entry.name);
    await closeDetails(page);
  }

  await page.setViewportSize({width: 390, height: 844});
  await openSeries(page, longKey);
  await expect(monthLabels(page)).toHaveText(['Dec', 'Feb', 'Apr', 'Jun', 'Aug', 'Oct']);
  const sheet = page.getByRole('dialog');
  const payments = detail(page)
    .getByRole('list', {name: 'Payments to Example Insurance'})
    .getByRole('listitem');
  // The reload earlier dropped the second page; the sheet loads it again.
  await detail(page).getByRole('button', {name: 'Load more'}).click();
  await expect(payments).toHaveCount(25);
  const oldest = payments.last();
  await expect
    .poll(async () => {
      const {y, height} = await boxOf(sheet);
      return Math.round(y + height);
    })
    .toBeLessThanOrEqual(844 + 1);
  await expect(oldest).not.toBeInViewport();
  const box = await boxOf(sheet);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let step = 0; step < 10; step++) await page.mouse.wheel(0, 600);
  await expect(oldest).toBeInViewport();
});

for (const wakeAfterMidnight of [false, true]) {
  test(`refreshes the local date and stops counting an ended payment ${wakeAfterMidnight ? 'when waking next day' : 'after midnight'}`, async ({
    page,
  }) => {
    await page.clock.install({time: new Date('2026-06-18T21:59:50Z')});
    await mockRecurring(page);
    const dates: string[] = [];
    await page.route('**/recurring-series?**', (route) => {
      const url = new URL(route.request().url());
      const asOf = url.searchParams.get('asOf')!;
      dates.push(asOf);
      const ended = asOf >= '2026-06-19';
      return fulfillJson(
        route,
        listsOf([
          series({
            key: GYM_KEY,
            name: 'Example Gym',
            status: ended ? 'ENDED' : 'ACTIVE',
            nextExpectedDate: '2026-06-13',
            flags: ended ? [] : ['LATE'],
            thisMonth: {paid: [], due: [{date: '2026-06-13', amount: '30.00', late: true}]},
          }),
        ]),
      );
    });
    await page.goto('/recurring');
    await expect(row(section(page, 'Late'), GYM_KEY)).toContainText(
      'Expected 13 Jun · 5 days late',
    );
    await expect(figureOf(page)).toContainText('Left to pay in June€30.00');

    if (wakeAfterMidnight) {
      await page.clock.setSystemTime(new Date('2026-06-18T22:00:05Z'));
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    } else {
      await page.clock.fastForward(15_000);
    }
    await expect.poll(() => dates[dates.length - 1]).toBe('2026-06-19');
    await page.getByRole('button', {name: 'Show 1 ended'}).click();
    await expect(row(section(page, 'Ended'), GYM_KEY)).toContainText('last paid 3 Sep');
    // Nothing counts any more.
    await expect(section(page, 'Late')).toBeHidden();
    await expect(figureOf(page)).toContainText('Left to pay in June€0.00');
  });
}

test('a later page of a series’ payments that fails keeps the loaded ones and tries that page again', async ({
  page,
}) => {
  await mockRecurring(page);
  const payments = Array.from({length: 25}, (_, index) =>
    payment(index, {
      bookingDate: new Date(Date.UTC(2026, 8, 25 - index)).toISOString().slice(0, 10),
      displayDescription: 'Example Gym',
      amount: '-24.00',
      bankAccountAlias: 'Example Current Account',
    }),
  );
  await page.route('**/bank-transactions?**', (route) => {
    if (!['fetch', 'xhr'].includes(route.request().resourceType())) return route.continue();
    const params = new URL(route.request().url()).searchParams;
    if (!params.has('filter[recurringSeriesKey]'))
      return fulfillJson(route, {transactions: [], total: 0});
    const size = Number(params.get('pagination[pageSize]'));
    const start = Number(params.get('pagination[pageIndex]')) * size;
    return fulfillJson(route, {transactions: payments.slice(start, start + size), total: 25});
  });
  const later = await failLaterPages(page, '**/bank-transactions?**', (params) => {
    const index = params.get('pagination[pageIndex]');
    return params.has('filter[recurringSeriesKey]') && index && index !== '0' ? index : null;
  });
  await page.goto('/recurring');
  await openSeries(page, GYM_KEY);

  const list = detail(page).getByRole('list', {name: 'Payments to Example Gym'});
  await expectFailedPageRetried(detail(page), list.getByRole('listitem'), later, {
    loaded: 20,
    after: 25,
  });
  await expect(list.getByRole('listitem').last()).toContainText(
    formatBankTransactionCompactDate(payments[24].bookingDate),
  );
});

test('opens a series as a removable filter on the transactions list', async ({page}) => {
  await mockRecurring(page);
  const listRequests: URL[] = [];
  const lastSeriesFilter = () =>
    listRequests[listRequests.length - 1]?.searchParams.get('filter[recurringSeriesKey]');
  await page.route('**/bank-transactions?**', (route) => {
    if (!['fetch', 'xhr'].includes(route.request().resourceType())) return route.continue();
    listRequests.push(new URL(route.request().url()));
    return fulfillJson(route, {transactions: [], total: 0});
  });
  await page.goto('/recurring');

  await openSeries(page, GYM_KEY);
  await detail(page).getByRole('link', {name: 'Open in Transactions'}).click();
  await expect(page).toHaveURL(new RegExp(`recurringSeriesKey=${GYM_KEY}`));
  await expect.poll(lastSeriesFilter).toBe(GYM_KEY);

  await page.getByRole('button', {name: 'Remove filter: One recurring payment'}).click();
  await expect(page).not.toHaveURL(/recurringSeriesKey/);
  await expect.poll(lastSeriesFilter).toBeNull();
});

test('lets a drill be cleared when its series is no longer found', async ({page}) => {
  await mockRecurring(page);
  await page.route('**/bank-transactions?**', (route) => {
    if (!['fetch', 'xhr'].includes(route.request().resourceType())) return route.continue();
    const url = new URL(route.request().url());
    // A correction moved a payment out, so the series is gone; a rate limit keeps the test from waiting out retries.
    return url.searchParams.get('filter[recurringSeriesKey]')
      ? fulfillJson(route, {statusCode: 429, message: 'ThrottlerException: Too Many Requests'}, 429)
      : fulfillJson(route, {transactions: [], total: 0});
  });
  await page.goto(`/transactions?recurringSeriesKey=${GYM_KEY}`);
  await expect(page.getByText("Couldn't load transactions")).toBeVisible();

  await page.getByRole('button', {name: 'Clear filters'}).click();
  await expect(page).not.toHaveURL(/recurringSeriesKey/);
  await expect(page.getByText("Couldn't load transactions")).toBeHidden();
});

for (const width of [1280, 390]) {
  test(`lists last month's late payment under Late and this month's paid early under Paid at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 844});
    await page.clock.setFixedTime(new Date('2026-10-15T10:00:00Z'));
    const state = await mockRecurring(page);
    state.expenses = [
      // October's rent, due on the 1st, was paid on 29 September and counts as paid in October.
      series({
        key: GYM_KEY,
        name: 'Example Rentals',
        typicalAmount: '650.00',
        latestAmount: '650.00',
        monthlyEquivalent: '650.00',
        anchorDay: 1,
        lastDate: '2026-09-29',
        nextExpectedDate: '2026-11-01',
        thisMonth: {paid: [{date: '2026-09-29', amount: '650.00'}], due: []},
      }),
      // September's phone bill has not arrived, and October's is due too.
      series({
        key: PHONE_KEY,
        name: 'Example Phone',
        anchorDay: 28,
        nextExpectedDate: '2026-09-28',
        flags: ['LATE'],
        thisMonth: {
          paid: [],
          due: [
            {date: '2026-09-28', amount: '30.00', late: true},
            {date: '2026-10-28', amount: '30.00', late: false},
          ],
        },
      }),
    ];
    await page.goto('/recurring');

    await expect(figureOf(page)).toContainText('€60.00€650.00 paid of €710.00');
    await expect(row(section(page, 'Late'), PHONE_KEY)).toContainText(
      'Expected 28 Sep · 17 days late',
    );
    await expect(row(section(page, 'Wednesday 28 October'), PHONE_KEY)).toBeVisible();
    // Last month's payments sit on the 1st, so the bars add up to the figures.
    const first = page.getByTestId('recurring-day-2026-10-01');
    await expect(first).toHaveAttribute('data-kind', 'late');
    await expect(first).toHaveAccessibleName(
      'Thu 1 Oct · Example Phone, Example Rentals · -€680.00',
    );
    await first.click();
    await expect(section(page, 'Late')).toBeInViewport();
    await page.getByRole('button', {name: /^Paid in October/}).click();
    await expect(row(section(page, 'Paid in October'), GYM_KEY)).toContainText('Paid 29 Sep');
    await expectNoHorizontalOverflow(page);
  });
}

test('says so when nothing recurring is found and when loading fails', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await mockJson(
    page,
    '**/accounts/me',
    createAccount({
      id: '00000000-0000-4000-8000-000000000301',
      name: 'Alex Example',
      email: 'user@example.com',
    }),
  );
  await mockBankConnections(page, () => []);
  let fail = false;
  // A rate limit is final, so the page shows the error without waiting out the retries.
  await page.route('**/recurring-series?**', (route) =>
    fail
      ? fulfillJson(route, {statusCode: 429, message: 'ThrottlerException: Too Many Requests'}, 429)
      : fulfillJson(route, listsOf([])),
  );
  await page.goto('/recurring');
  await expect(page.getByText('No recurring payments found yet')).toBeVisible();
  await expect(
    page.getByText('A yearly payment of the same amount counts after two', {exact: false}),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);

  fail = true;
  await page.reload();
  await expect(page.getByText("Couldn't load recurring payments")).toBeVisible();
  fail = false;
  await page.getByRole('button', {name: 'Try again'}).click();
  await expect(page.getByText('No recurring payments found yet')).toBeVisible();
});

for (const locale of ['en-GB', 'de-DE']) {
  test.describe(`in ${locale}`, () => {
    test.use({locale});

    test('keeps every fact on two lines on a narrow phone', async ({page}) => {
      await page.setViewportSize({width: 320, height: 700});
      await page.clock.setFixedTime(new Date('2026-10-28T10:00:00Z'));
      const state = await mockRecurring(page);
      // The widest a fact gets: a large varying bill in a three-letter currency, due in weeks.
      state.expenses = [
        series({
          key: GYM_KEY,
          name: 'Example Insurance',
          amountKind: 'VARIABLE',
          currency: 'CHF',
          typicalAmount: '11482.40',
          latestAmount: '11482.40',
          monthlyEquivalent: '11482.40',
          amountRange: {low: '1648.00', high: '11694.00'},
          // The longest "Next" label: three-digit days late.
          nextExpectedDate: '2026-06-28',
          flags: ['LATE'],
          firstDate: '2016-09-27',
          transactionCount: 1234,
        }),
      ];
      await page.goto('/recurring');
      await openSeries(page, GYM_KEY);
      await expect(detail(page)).toContainText('Next · 122 days late');
      await expectFactsOnTwoLines(page);
      await expectNoHorizontalOverflow(page);
    });
  });
}

test('hiding a series does not reload its payments', async ({page}) => {
  await mockRecurring(page);
  const paymentReads: string[] = [];
  await page.route('**/bank-transactions?**', (route) => {
    if (!['fetch', 'xhr'].includes(route.request().resourceType())) return route.continue();
    // Home's recent transactions share the endpoint; only the series' own reads count.
    if (new URL(route.request().url()).searchParams.has('filter[recurringSeriesKey]'))
      paymentReads.push(route.request().url());
    return fulfillJson(route, {transactions: [], total: 0});
  });
  await page.goto('/recurring');
  await openSeries(page, GYM_KEY);
  await expect.poll(() => paymentReads.length).toBe(1);
  await detail(page).getByRole('button', {name: 'Not recurring'}).click();
  await expect(page.getByText('Hidden from recurring payments.')).toBeVisible();
  await expect(detail(page).getByRole('button', {name: 'Count as recurring again'})).toBeEnabled();
  // Hiding changes what counts, not which payments belong to the series.
  expect(paymentReads).toHaveLength(1);
});
