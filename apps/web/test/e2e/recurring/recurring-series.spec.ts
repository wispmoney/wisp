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
import {
  barFills,
  chartBars,
  inspectBar,
  panelChart,
  themeColour,
  valueTicks,
} from '../../utils/panel-chart';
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
    priceHistory: null,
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
        priceHistory: [{amount: '24.00', from: '2026-04-17', to: '2026-10-02', count: 7}],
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
        transactionCount: 7,
        priceChange: {amount: '2.00', since: '2026-08-03'},
        priceHistory: [
          {amount: '13.99', from: '2026-04-03', to: '2026-05-03', count: 2},
          {amount: '12.99', from: '2026-06-03', to: '2026-07-03', count: 2},
          {amount: '14.99', from: '2026-08-03', to: '2026-10-03', count: 3},
        ],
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
        priceHistory: [
          {amount: '2400.00', from: '2026-01-25', to: '2026-06-25', count: 6},
          {amount: '2500.00', from: '2026-07-25', to: '2026-09-25', count: 3},
        ],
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
    const button = element.querySelector<HTMLElement>('[data-button]')!;
    return {
      font: getComputedStyle(element).fontFamily.split(',')[0].replace(/"/g, ''),
      size: getComputedStyle(element).fontSize,
      radius: getComputedStyle(element).borderRadius,
      buttonSize: getComputedStyle(button).fontSize,
      // The toast moves in under a transform, which a bounding box would include.
      buttonHeight: button.offsetHeight,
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

const properties = (page: Page) => detail(page).locator('dl > div');
const hideSwitch = (page: Page) =>
  detail(page).getByRole('switch', {name: 'Hide from recurring bills and totals'});

/** Every property keeps its label and value on one line each, and nothing is cut off. */
async function expectPropertiesOnOneLine(page: Page) {
  for (const property of await properties(page).all()) {
    const lines = await property.evaluate((element) =>
      [...element.children].map((part) => {
        const tops: number[] = [];
        const walker = document.createTreeWalker(part, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const range = document.createRange();
          range.selectNodeContents(node);
          for (const rect of range.getClientRects()) tops.push(rect.top);
        }
        // Text in another font on the same line can sit a pixel or two lower; a new line is a line height down.
        const lineTops = tops
          .sort((a, b) => a - b)
          .filter((top, index, all) => index === 0 || top - all[index - 1] > 4);
        const cut = [part, ...part.querySelectorAll('*')].some(
          (child) => child.scrollWidth > child.clientWidth,
        );
        return {lines: lineTops.length, cut};
      }),
    );
    expect(lines, await property.innerText()).toEqual([
      {lines: 1, cut: false},
      {lines: 1, cut: false},
    ]);
  }
}

for (const viewport of [
  {width: 1280, height: 800},
  {width: 390, height: 844},
]) {
  const wide = viewport.width >= 1024;

  // The seeded flow (recurring-month.spec.ts) covers the headline, the bar, the sections and hiding. These are the
  // cases its seed has no room for: a bill paid and still due, price hints, a yearly bill, ended and hidden series.
  test(`puts a bill paid and still due in both places, hints at price changes and folds ended and hidden series at ${viewport.width}px`, async ({
    page,
  }) => {
    test.slow();
    await page.setViewportSize(viewport);
    await page.clock.setFixedTime(new Date('2026-10-15T10:00:00Z'));
    const state = await mockRecurring(page);
    await page.goto('/recurring');

    await expect(page.getByRole('heading', {name: 'Recurring', level: 1})).toBeVisible();
    await expect(figureOf(page)).toHaveText(
      'Left to pay in October€117.19Bills this month€38.99 paid of €156.18 · +€2,500.00 income to come',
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
    const paidRow = row(section(page, 'Paid in October'), GYM_KEY);
    const [rowBox, tileBox] = await Promise.all([
      boxOf(paidRow.getByRole('button')),
      boxOf(paidRow.getByTestId('merchant-logo-tile')),
    ]);
    expect({row: rowBox.height, tile: [tileBox.width, tileBox.height]}).toEqual(
      wide ? {row: 44, tile: [24, 24]} : {row: 60, tile: [36, 36]},
    );
    await expectNoHorizontalOverflow(page);

    // Newest first, as the API lists a series' payments.
    const paymentsOf = new Map([
      [
        ENERGY_KEY,
        ['61.00', '95.00', '48.00', '80.00', '77.00', '160.00'].map((amount, index) =>
          payment(index, {
            bookingDate: `2026-0${index + 4}-05`,
            displayDescription: 'Example Energy',
            amount: `-${amount}`,
            bankAccountAlias: 'Example Current Account',
          }),
        ),
      ],
      [
        SALARY_KEY,
        ['2400.00', '2600.00', '2500.00'].map((amount, index) =>
          payment(10 + index, {
            bookingDate: `2026-0${index + 7}-25`,
            displayDescription: 'Example Employer',
            amount,
            bankAccountAlias: 'Example Current Account',
          }),
        ),
      ],
    ]);
    await page.route('**/bank-transactions?**', (route) => {
      if (!['fetch', 'xhr'].includes(route.request().resourceType())) return route.continue();
      const key = new URL(route.request().url()).searchParams.get('filter[recurringSeriesKey]');
      const transactions = [...(paymentsOf.get(key ?? '') ?? [])].reverse();
      return fulfillJson(route, {transactions, total: transactions.length});
    });

    await row(section(page, 'Late'), ENERGY_KEY).getByRole('button').click();
    await expect(page).toHaveURL(new RegExp(`[?&]series=${ENERGY_KEY}`));
    await expect(page.getByRole('dialog')).toHaveCount(wide ? 0 : 1);
    const header = detail(page).locator('header');
    await expect(header).toHaveText(
      'Recurring paymentabout €79Example EnergyMonthly · Entertainment',
    );
    await expect(
      detail(page).getByRole('img', {
        name: '6 payments from 5 Apr to 5 Sep, between €48.00 and €160.00. The dashed line marks the usual amount, €79. The table below lists every payment.',
      }),
    ).toBeVisible();
    const payments = detail(page).getByRole('table', {name: 'Last 6 payments'}).getByRole('row');
    await expect(payments).toHaveCount(7);
    await expect(payments.nth(3)).toHaveText('5 Jun 2026€48.00');
    await expect(payments.last()).toHaveText('5 Sep 2026€160.00');
    await expect(valueTicks(detail(page))).toHaveText([
      '€0',
      '€30',
      '€60',
      '€90',
      '€120',
      '€150',
      '€180',
    ]);
    const billFill = await themeColour(page, 'chart-primary');
    await expect.poll(() => barFills(detail(page))).toEqual([billFill]);
    await expect(panelChart(detail(page)).locator('.recharts-reference-line line')).toHaveCount(1);
    const note = detail(page).getByTestId('chart-readout');
    const chartTitle = detail(page).getByRole('heading', {name: 'Last 6 payments'});
    await expect(note).toHaveText('');
    await animationsSettled(detail(page));
    const chartTop = (await boxOf(panelChart(detail(page)).locator('svg.recharts-surface'))).y;
    await inspectBar(page, chartBars(detail(page)).last());
    await expect(header).toHaveText(
      'Recurring payment€160.00Example EnergyMonthly · Entertainment',
    );
    await expect(note).toHaveText('On 5 Sep');
    const [noteBox, titleBox] = await Promise.all([boxOf(note), boxOf(chartTitle)]);
    expect(
      Math.abs(noteBox.y + noteBox.height / 2 - (titleBox.y + titleBox.height / 2)),
    ).toBeLessThan(2);
    expect(noteBox.x).toBeGreaterThan(titleBox.x + titleBox.width);
    expect((await boxOf(panelChart(detail(page)).locator('svg.recharts-surface'))).y).toBe(
      chartTop,
    );
    await inspectBar(page, chartBars(detail(page)).nth(2));
    await expect(header).toHaveText('Recurring payment€48.00Example EnergyMonthly · Entertainment');
    await expect(note).toHaveText('On 5 Jun');
    await header.hover();
    await expect(header).toHaveText(
      'Recurring paymentabout €79Example EnergyMonthly · Entertainment',
    );
    await expect(note).toHaveText('');
    await expect(properties(page)).toHaveText([
      'ExpectedMon 5 Oct · 10 days late',
      'Usually€79',
      'Latest payment€160.00 · higher than usual',
      'Per yearabout €1,020',
      'Payments6 since Apr 2026',
    ]);
    await expectPropertiesOnOneLine(page);
    await expect(detail(page).getByRole('heading', {name: 'Price history'})).toBeHidden();
    await expectNoHorizontalOverflow(page);
    await closeDetails(page);

    await openSeries(page, SALARY_KEY);
    await expect(properties(page).filter({hasText: /^(Amount|Price)/})).toHaveText(
      'Amount€2,500.00',
    );
    await expect(detail(page).getByRole('region', {name: 'Amount history'})).toBeVisible();
    await closeDetails(page);

    await openSeries(page, STREAMING_KEY);
    await expect(properties(page)).toHaveText([
      'Next paymentTue 3 Nov · in 19 days',
      'Price€14.99',
      'Per year€180',
      'Payments7 since Apr 2026',
    ]);
    const prices = detail(page).getByRole('region', {name: 'Price history'}).getByRole('listitem');
    await expect(prices).toHaveText([
      'Since Aug 2026 · 3 payments€14.99+€2.00',
      'Jun 2026 to Jul 2026 · 2 payments€12.99−€1.00',
      'Apr 2026 to May 2026 · 2 payments€13.99',
    ]);
    await expect(prices.first().getByText('+€2.00')).toHaveClass(/text-warning/);
    await expect(prices.nth(1).getByText('−€1.00')).not.toHaveClass(/text-warning/);
    await expectPropertiesOnOneLine(page);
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
    await openSeries(page, OLD_KEY);
    await expect(detail(page).locator('header')).toHaveText(
      'Recurring payment€30.00Example Old PlanMonthly · Entertainment · Ended',
    );
    await expect(properties(page).first()).toHaveText('Latest paymentTue 3 Mar');
    await closeDetails(page);

    // A four-weekly bill costs thirteen payments a year: twelve of its monthly contribution. Its price never changed.
    await openSeries(page, GYM_KEY);
    await expect(properties(page).filter({hasText: 'Per year'})).toHaveText('Per year€312');
    await expect(detail(page).getByRole('heading', {name: 'Price history'})).toBeHidden();
    await expect(hideSwitch(page)).not.toBeChecked();
    await hideSwitch(page).click();
    await expect(hideSwitch(page)).toBeChecked();
    await expectToastStyle(page, 'Undo', viewport.width);
    await closeDetails(page);
    await expect(figureOf(page)).toHaveText(
      'Monthly bills cost about€124.68Bills by category€1,496.16 a year',
    );
    await expect(row(page, GYM_KEY)).toHaveCount(1);
    await expect(row(section(page, 'Hidden'), GYM_KEY)).toBeVisible();
    await openSeries(page, GYM_KEY);
    await expect(hideSwitch(page)).toBeChecked();
    await hideSwitch(page).click();
    await expect(hideSwitch(page)).not.toBeChecked();
    await closeDetails(page);
    await expect(figureOf(page)).toHaveText(
      'Monthly bills cost about€150.68Bills by category€1,808.16 a year',
    );

    expect(state.writes).toEqual([
      {key: GYM_KEY, hidden: true},
      {key: GYM_KEY, hidden: false},
    ]);

    state.income = state.income.map((one) => ({
      ...one,
      amountKind: 'VARIABLE',
      amountRange: {low: '2400.00', high: '2600.00'},
      priceHistory: null,
    }));
    await page.reload();
    await openSeries(page, SALARY_KEY);
    await expect(detail(page).locator('header')).toContainText('about +€2,500');
    await expect(chartBars(detail(page))).toHaveCount(3);
    const incomeFill = await themeColour(page, 'chart-in');
    await expect.poll(() => barFills(detail(page))).toEqual([incomeFill]);
    await inspectBar(page, chartBars(detail(page)).nth(1));
    await expect(detail(page).locator('header')).toHaveText(
      'Recurring payment+€2,600.00Example EmployerMonthly · Entertainment',
    );
    await expect(detail(page).getByTestId('chart-readout')).toHaveText('On 25 Aug');
    await detail(page).locator('header').hover();
    await expect(detail(page).locator('header')).toContainText('about +€2,500');
    await closeDetails(page);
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
    // On while the earlier payments count as this bill's.
    const include = detail(page).getByRole('switch', {
      name: 'Count Example Motion Ltd as the same payment',
    });
    const count = properties(page).filter({hasText: /^Payments/});
    await expect(include).toBeChecked();
    await expect(count).toHaveText('Payments7 since Jan 2026');
    await expectNoHorizontalOverflow(page);

    await include.click();
    await expect(page.getByText('Unlinked from Example Motion Ltd.')).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`[?&]series=${currentKey}`));
    await expect(include).not.toBeChecked();
    await expect(count).toHaveText('Payments4 since Jul 2026');
    await expect(include).toBeFocused();
    await expect(row(page, currentKey)).toBeVisible();
    await page.getByRole('button', {name: 'Undo'}).click();
    await expect(page).toHaveURL(new RegExp(`[?&]series=${joinedKey}`));
    await expect(include).toBeChecked();
    await expect(count).toHaveText('Payments7 since Jan 2026');
    await expect(row(page, joinedKey)).toBeVisible();

    await include.click();
    await expect(include).not.toBeChecked();
    await expect(page).toHaveURL(new RegExp(`[?&]series=${currentKey}`));
    await include.click();
    await expect(page.getByText('Linked with Example Motion Ltd again.').last()).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`[?&]series=${joinedKey}`));
    await expect(include).toBeChecked();
    await expect(include).toBeFocused();

    // An open bill that leaves the list for another reason closes its details, never opening a bill listed before.
    await page.route('**/recurring-series/*/hidden', (route) => {
      state.expenses = [sibling];
      return route.fulfill({status: 204});
    });
    await hideSwitch(page).click();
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

test('shows a series hidden at once, then shown again when hiding could not be saved', async ({
  page,
}) => {
  await mockRecurring(page);
  let answer!: () => void;
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route('**/recurring-series/*/hidden', async (route) => {
    await held;
    return fulfillJson(route, {statusCode: 404, message: 'Recurring payment not found.'}, 404);
  });
  await page.goto('/recurring');
  await openSeries(page, GYM_KEY);
  const hide = hideSwitch(page);
  await hide.click();
  try {
    await expect(hide).toBeChecked();
    await expect(detail(page)).toHaveAttribute('aria-busy', 'true');
  } finally {
    answer();
  }
  const failed = page.getByText("Couldn't hide this recurring payment. Try again.");
  await expect(failed).toBeVisible();
  expect(await countAfterToasts(page, failed)).toBe(1);
  await expect(hide).not.toBeChecked();
  await expect(hide).toBeEnabled();
});

test('lists the quarterly and yearly bills due within a year under Coming up, soonest first', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-10-15T10:00:00Z'));
  const state = await mockRecurring(page);
  const yearly = {cadence: 'YEARLY', typicalAmount: '120.00', monthlyEquivalent: '10.00'} as const;
  state.expenses = [
    series({
      key: INSURANCE_KEY,
      name: 'Example Insurance',
      ...yearly,
      nextExpectedDate: '2027-03-10',
    }),
    series({
      key: STREAMING_KEY,
      name: 'Example Water',
      cadence: 'QUARTERLY',
      monthlyEquivalent: '10.00',
      nextExpectedDate: '2026-12-01',
    }),
    // Past the twelve months from October.
    series({
      key: 'b1'.repeat(16),
      name: 'Example Licence',
      ...yearly,
      nextExpectedDate: '2027-10-02',
    }),
    // Late, so This month lists it.
    series({
      key: 'b2'.repeat(16),
      name: 'Example Tax',
      cadence: 'QUARTERLY',
      nextExpectedDate: '2026-10-05',
    }),
    series({key: GYM_KEY, name: 'Example Gym', nextExpectedDate: '2026-10-20'}),
    series({
      key: OLD_KEY,
      name: 'Example Old Plan',
      ...yearly,
      status: 'ENDED',
      nextExpectedDate: '2026-11-01',
    }),
  ];
  await page.goto('/recurring');
  await showView(page, 'All');

  const comingUp = section(page, 'Coming up').getByRole('listitem');
  await expect(comingUp).toHaveText([
    'Example WaterDecDec€30.00',
    'Example InsuranceMarMar€120.00',
  ]);
  await comingUp.first().getByRole('button').click();
  await expect(detail(page)).toContainText('Example Water');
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
    series({
      key: 'f4'.repeat(16),
      name: 'Example Cloud',
      currency: 'USD',
      amountKind: 'VARIABLE',
      typicalAmount: '45.00',
      latestAmount: '90.00',
      monthlyEquivalent: null,
      amountRange: {low: '45.00', high: '90.00'},
      recentPayments: [
        {date: '2026-08-08', amount: '45.00'},
        {date: '2026-09-08', amount: '45.00'},
        {date: '2026-10-08', amount: '90.00'},
      ],
      lastDate: '2026-10-08',
      nextExpectedDate: '2026-11-08',
      anchorDay: 8,
      thisMonth: {paid: [{date: '2026-10-08', amount: null}], due: []},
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
    'Left to pay in October€0.00Bills this month€30.00 paid of €30.00 · +€100.00 income to come4 more are left out of the figures until their payments are converted.',
  );
  await expect(page.getByTestId('recurring-chart').getByRole('img')).toHaveAccessibleName(
    'Paid €30.00',
  );
  // Not converted yet, its own price is the amount, once.
  await expect(row(section(page, 'Tuesday 27 October'), APP_STORE_KEY)).toContainText('$9.99');
  await expect(row(section(page, 'Tuesday 27 October'), APP_STORE_KEY)).not.toContainText('€');
  await expect(row(section(page, 'Late'), {name: 'Example Hosting'})).toContainText('$5.00');
  await page.getByRole('button', {name: /^Paid in October/}).click();
  await expect(row(section(page, 'Paid in October'), {name: 'Example Cloud'})).toContainText(
    '$90.00',
  );
  await showView(page, 'All');
  await expect(page.getByTestId('recurring-chart').getByRole('img')).toHaveAccessibleName(
    'Entertainment €30.00 a month',
  );
});

test('a later page of a recurring payment’s payments that fails keeps the listed ones and tries that page again', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-10-15T10:00:00Z'));
  const state = await mockRecurring(page);
  const key = 'e9'.repeat(16);
  state.expenses = [
    series({
      key,
      name: 'Example Insurance',
      typicalAmount: '9.00',
      monthlyEquivalent: '9.00',
      transactionCount: 45,
      firstDate: '2023-02-03',
    }),
  ];
  const payments = Array.from({length: 45}, (_, index) =>
    payment(300 + index, {
      bookingDate: new Date(Date.UTC(2023, 1 + index, 3)).toISOString().slice(0, 10),
      displayDescription: 'Example Insurance',
      amount: '-9.00',
      bankAccountAlias: 'Example Current Account',
    }),
  ).reverse();
  let answerLast = () => {};
  const lastAnswered = new Promise<void>((resolve) => (answerLast = resolve));
  await page.route('**/bank-transactions?**', async (route) => {
    if (!['fetch', 'xhr'].includes(route.request().resourceType())) return route.continue();
    const params = new URL(route.request().url()).searchParams;
    if (params.get('pagination[pageIndex]') === '2') await lastAnswered;
    const size = Number(params.get('pagination[pageSize]'));
    const index = Number(params.get('pagination[pageIndex]'));
    // A payment synced after the first read moves every later page down by one.
    const start = Math.max(0, index * size - 1);
    return fulfillJson(route, {transactions: payments.slice(start, start + size), total: 45});
  });
  const later = await failLaterPages(page, '**/bank-transactions?**', (params) => {
    const index = params.get('pagination[pageIndex]');
    return index === '0' ? null : index;
  });
  await page.goto('/recurring');
  await openSeries(page, key);
  const listed = detail(page)
    .getByRole('list', {name: 'Payments to Example Insurance'})
    .getByRole('listitem');
  const listedIds = () =>
    listed.evaluateAll((rows) => rows.map((row) => row.dataset.transactionId));
  await expect(listed).toHaveCount(10);
  await expect(detail(page).getByRole('link', {name: 'All 45', exact: true})).toBeVisible();
  await detail(page).getByRole('button', {name: 'Load more'}).click();
  await expect(listed).toHaveCount(20);
  expect(await listedIds()).toEqual(payments.slice(0, 20).map(({id}) => id));
  await expectFailedPageRetried(detail(page), listed, later, {loaded: 20, after: 30});
  expect(await listedIds()).toEqual(payments.slice(0, 30).map(({id}) => id));
  const loadMore = detail(page).getByRole('button', {name: 'Load more'});
  try {
    await loadMore.click();
    await expect(loadMore).toHaveAttribute('aria-busy', 'true');
    await expect(listed).toHaveCount(30);
  } finally {
    answerLast();
  }
  await expect(listed).toHaveCount(40);
  expect(await listedIds()).toEqual(payments.slice(0, 40).map(({id}) => id));
  await loadMore.click();
  await expect(listed).toHaveCount(45);
  expect(await listedIds()).toEqual(payments.map(({id}) => id));
  await expect(loadMore).toBeHidden();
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
        transactionCount: 35,
        firstDate: '2023-12-03',
      }),
      year: '€108',
      months: ['Dec', 'Feb', 'Apr', 'Jun', 'Aug', 'Oct'],
      payments: Array.from({length: 35}, (_, index) => {
        const month = new Date(Date.UTC(2023, 11 + index, 3)).toISOString().slice(0, 10);
        return payment(200 + index, {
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
  // Only a varying amount charts its payments, so each history is given as one.
  for (const history of histories) history.entry = {...history.entry, amountKind: 'VARIABLE'};
  state.expenses = histories.map(({entry}) => entry);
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
    await expect(properties(page).filter({hasText: 'Per year'})).toHaveText(
      `Per yearabout ${year}`,
    );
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
    const listed = detail(page)
      .getByRole('list', {name: `Payments to ${entry.name}`})
      .getByRole('listitem');
    const shown = payments.slice(-10).reverse();
    await expect(listed).toHaveCount(shown.length);
    for (const [at, source] of shown.entries())
      await expect(listed.nth(at)).toHaveAttribute('data-transaction-id', source.id);
    await expect(listed.first()).toContainText(
      formatBankTransactionCompactDate(shown[0].bookingDate),
    );
    if (payments.length > 20) {
      const last = shown[shown.length - 1];
      let answer = () => {};
      const answered = new Promise<void>((resolve) => (answer = resolve));
      await page.route(`**/bank-transactions/${last.id}`, async (route) => {
        await answered;
        await fulfillJson(route, last);
      });
      // A payment opens inside the panel with the row already loaded, and Back returns to the series at that row.
      const lastLink = listed.last().getByRole('link');
      await lastLink.click();
      await expect(page).toHaveURL(new RegExp(`[?&]series=${entry.key}`));
      await expect(page).toHaveURL(new RegExp(`[?&]payment=${last.id}`));
      try {
        await expect(page.getByTestId('bank-transaction-inspector-body')).toContainText('-€9.00');
      } finally {
        answer();
      }
      await page.getByRole('button', {name: 'Back to recurring payment'}).click();
      await expect(page).not.toHaveURL(/[?&]payment=/);
      await expect(detail(page)).toBeVisible();
      await expect(lastLink).toBeFocused();
      // The open payment is in the address, so a reload shows it again.
      await lastLink.click();
      await page.reload();
      await expect(page.getByTestId('bank-transaction-inspector-body')).toContainText('-€9.00');
      await page.getByRole('button', {name: 'Back to recurring payment'}).click();
      await expect(detail(page)).toBeVisible();
      // An address naming no payment opens the series.
      await page.goto(`/recurring?series=${entry.key}&payment=totals`);
      await expect(detail(page)).toBeVisible();
      await expect(page).not.toHaveURL(/[?&]payment=/);
      const listedIds = () =>
        listed.evaluateAll((rows) => rows.map((row) => row.dataset.transactionId));
      const newest = (count: number) =>
        payments
          .map(({id}) => id)
          .reverse()
          .slice(0, count);
      const loadMore = detail(page).getByRole('button', {name: 'Load more'});
      for (const count of [20, 30, payments.length]) {
        await loadMore.click();
        await expect(listed).toHaveCount(count);
        expect(await listedIds()).toEqual(newest(count));
      }
      await expect(loadMore).toBeHidden();
    } else if (payments.length <= 10) {
      await expect(detail(page).getByRole('button', {name: 'Load more'})).toBeHidden();
    }
    await detail(page)
      .getByRole('link', {name: `All ${payments.length}`, exact: true})
      .click();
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
  await expect(payments).toHaveCount(10);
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
    await expect(section(page, 'Late')).toBeHidden();
    await expect(figureOf(page)).toContainText('Left to pay in June€0.00');
  });
}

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
  await detail(page)
    .getByRole('link', {name: /^All \d+$/})
    .click();
  await expect(page).toHaveURL(new RegExp(`recurringSeriesKey=${GYM_KEY}`));
  await expect.poll(lastSeriesFilter).toBe(GYM_KEY);

  await expect(page.getByRole('button', {name: 'Filter and sort', exact: true})).toBeVisible();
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

    await expect(figureOf(page)).toContainText('€60.00Bills this month€650.00 paid of €710.00');
    // The bar's parts add up to the figures.
    await expect(page.getByTestId('recurring-chart').getByRole('img')).toHaveAccessibleName(
      'Paid €650.00, Late €30.00, Still due €30.00',
    );
    await expect(row(section(page, 'Late'), PHONE_KEY)).toContainText(
      'Expected 28 Sep · 17 days late',
    );
    await expect(row(section(page, 'Wednesday 28 October'), PHONE_KEY)).toBeVisible();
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

    test('keeps every property on one line on a phone', async ({page}) => {
      await page.setViewportSize({width: 375, height: 700});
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
      await expect(properties(page).first()).toHaveText('ExpectedSun 28 Jun · 122 days late');
      await expectPropertiesOnOneLine(page);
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
  await hideSwitch(page).click();
  await expect(page.getByText('Hidden from recurring payments.')).toBeVisible();
  await expect(hideSwitch(page)).toBeChecked();
  // Hiding changes what counts, not which payments belong to the series.
  expect(paymentReads).toHaveLength(1);
});
