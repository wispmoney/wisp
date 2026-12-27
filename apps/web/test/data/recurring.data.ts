import type {Page} from '@playwright/test';
import type {
  Account,
  BankConnection,
  BankTransactionsResponse,
  DataCoverage,
  RecurringChanges,
  RecurringExpectedPayments,
  RecurringPaidPayment,
  RecurringSeries,
  RecurringSeriesList,
  ReportingCurrency,
  ScopedRecurringExpectedPayments,
  ScopedRecurringSeriesLists,
} from '@wisp/contracts';

import {
  SETTLED_REPORTING_CURRENCY,
  fulfillJson,
  mockApi,
  mockBankConnections,
} from '../utils/api-mocks';
import {createAccount} from './account.data';
import {MOCK_CONNECTION} from './bank-connection.data';
import {createBankTransaction} from './bank-transaction.data';
import {reportScope} from './report-scope.data';

export function recurringSeries(
  overrides: Partial<RecurringSeries> & Pick<RecurringSeries, 'key' | 'name'>,
) {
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
    cancellation: null,
    continuation: null,
    amountRange: null,
    recentPayments: [],
    category: 'ENTERTAINMENT',
    bankAccountId: '00000000-0000-4000-8000-000000000097',
    merchantLogoUrl: null,
    thisMonth: {paid: [], due: []},
    nextMonth: {paid: [], due: []},
    ...overrides,
  } satisfies RecurringSeries;
}

const sum = (payments: Pick<RecurringPaidPayment, 'amount'>[]) =>
  (
    payments.reduce((total, {amount}) => total + Math.round(Number(amount ?? 0) * 100), 0) / 100
  ).toFixed(2);

function followingMonth(month: string) {
  const [year, index] = month.split('-').map(Number);
  return index === 12 ? `${year + 1}-01` : `${year}-${String(index + 1).padStart(2, '0')}`;
}

function recurringList(entries: RecurringSeries[], month: string): RecurringSeriesList {
  const shown = entries.map((entry) =>
    !entry.hidden && entry.status === 'ACTIVE'
      ? entry
      : {...entry, thisMonth: null, nextMonth: null},
  );
  const months = shown.flatMap(({thisMonth}) => (thisMonth ? [thisMonth] : []));
  const nextMonths = shown.flatMap(({nextMonth}) => (nextMonth ? [nextMonth] : []));
  const total = shown
    .filter(({thisMonth}) => thisMonth !== null)
    .reduce((cents, entry) => cents + Math.round(Number(entry.monthlyEquivalent ?? 0) * 100), 0);
  return {
    series: [...shown].sort((a, b) => Number(a.hidden) - Number(b.hidden)),
    monthlyTotal: (total / 100).toFixed(2),
    unconvertedCount: shown.filter(
      ({thisMonth, monthlyEquivalent}) => thisMonth !== null && monthlyEquivalent === null,
    ).length,
    thisMonth: {
      month,
      paid: sum(months.flatMap(({paid}) => paid)),
      remaining: sum(months.flatMap(({due}) => due)),
    },
    nextMonth: {
      month: followingMonth(month),
      remaining: sum(nextMonths.flatMap(({due}) => due)),
    },
    baseCurrency: 'EUR',
  };
}

export function recurringLists(
  expenses: RecurringSeries[],
  income: RecurringSeries[] = [],
  month = '2026-10',
): ScopedRecurringSeriesLists {
  return {
    expenses: recurringList(expenses, month),
    income: recurringList(income, month),
    scope: reportScope(`${month}-01`, null),
  };
}

export function recurringExpected(
  {expenses, income, scope}: ScopedRecurringSeriesLists,
  {from, to}: Pick<RecurringExpectedPayments, 'from' | 'to'>,
): ScopedRecurringExpectedPayments {
  const payments = [...expenses.series, ...income.series]
    .flatMap((series) =>
      [series.thisMonth, series.nextMonth].flatMap((month) =>
        (month?.due ?? [])
          .filter(({date, late}) => !late && date >= from && date <= to)
          .map(({date, amount}) => ({
            date,
            amount,
            series,
          })),
      ),
    )
    .sort((a, b) => a.date.localeCompare(b.date));
  const totalOf = (direction: RecurringSeries['direction']) =>
    sum(payments.filter(({series}) => series.direction === direction));
  return {
    from,
    to,
    payments,
    expenseTotal: totalOf('EXPENSE'),
    incomeTotal: totalOf('INCOME'),
    baseCurrency: expenses.baseCurrency,
    scope,
  };
}

const SLOW_BANK_ACCOUNT = '00000000-0000-4000-8000-000000000303';
export const SLOW_BANK = 'BeispielgenossenschaftsbankOberallgäuNiederbayern';
const SLOW_CONNECTION: BankConnection = {
  ...MOCK_CONNECTION,
  id: '00000000-0000-4000-8000-000000000304',
  aspspName: SLOW_BANK,
  bankAccounts: [{...MOCK_CONNECTION.bankAccounts[0], id: SLOW_BANK_ACCOUNT}],
};

const key = (index: number) => index.toString(16).padStart(32, 'a');
const CHANGED = new Set([10, 12, 18, 16, 19, 20, 300].map(key));

export function worstCaseRecurring(): ScopedRecurringSeriesLists {
  const onTheFirst = Array.from({length: 8}, (_, index) =>
    recurringSeries({
      key: key(100 + index),
      name: `Example Subscription Service ${index + 1}`,
      typicalAmount: '9.99',
      latestAmount: '9.99',
      monthlyEquivalent: '9.99',
      lastDate: '2026-10-01',
      nextExpectedDate: '2026-11-01',
      anchorDay: 1,
      thisMonth: {paid: [{date: '2026-10-01', amount: '9.99'}], due: []},
    }),
  );
  const onOneDay = Array.from({length: 30}, (_, index) =>
    recurringSeries({
      key: key(300 + index),
      name:
        index % 2
          ? `Example Streaming Plan ${index + 1}`
          : 'Example Cloud Storage Premium Family Plan',
      category: index % 3 ? 'ENTERTAINMENT' : null,
      typicalAmount: '12.99',
      latestAmount: '12.99',
      monthlyEquivalent: '12.99',
      lastDate: '2026-09-22',
      nextExpectedDate: '2026-10-22',
      anchorDay: 22,
      thisMonth: {paid: [], due: [{date: '2026-10-22', amount: '12.99', late: false}]},
      nextMonth: {paid: [], due: [{date: '2026-11-22', amount: '12.99', late: false}]},
    }),
  );
  const more = Array.from({length: 40}, (_, index) =>
    recurringSeries({
      key: key(200 + index),
      name: `Example Bill ${index + 1}`,
      cadence: 'YEARLY',
      typicalAmount: '1234.56',
      latestAmount: '1234.56',
      monthlyEquivalent: '102.88',
      nextExpectedDate: '2027-02-14',
      anchorDay: 14,
    }),
  );
  return recurringLists(
    [
      recurringSeries({
        key: key(10),
        name: 'Example International Holdings Netherlands B.V. Facilities Department',
        amountKind: 'VARIABLE',
        typicalAmount: '98765.43',
        latestAmount: '123456.78',
        monthlyEquivalent: '98765.43',
        amountRange: {low: '87654.32', high: '123456.78'},
        nextExpectedDate: '2026-10-07',
        anchorDay: 7,
        flags: ['LATE', 'HIGHER_THAN_USUAL'],
        thisMonth: {paid: [], due: [{date: '2026-10-07', amount: '98765.43', late: true}]},
      }),
      recurringSeries({
        key: key(11),
        name: 'Example Weekly Vegetable Box Delivery',
        cadence: 'WEEKLY',
        anchorDay: null,
        typicalAmount: '42.50',
        latestAmount: '42.50',
        monthlyEquivalent: '184.17',
        lastDate: '2026-10-14',
        nextExpectedDate: '2026-10-21',
        priceChange: {amount: '2.50', since: '2026-09-02'},
        thisMonth: {
          paid: ['2026-10-01', '2026-10-07', '2026-10-14'].map((date) => ({
            date,
            amount: '42.50',
          })),
          due: ['2026-10-21', '2026-10-28'].map((date) => ({date, amount: '42.50', late: false})),
        },
        nextMonth: {
          paid: [],
          due: ['2026-11-04', '2026-11-11', '2026-11-18', '2026-11-25'].map((date) => ({
            date,
            amount: '42.50',
            late: false,
          })),
        },
      }),
      recurringSeries({
        key: key(12),
        name: 'ExampleZürichVersicherungsGesellschaftAktiengesellschaft',
        currency: 'CHF',
        cadence: 'QUARTERLY',
        typicalAmount: '11482.40',
        latestAmount: '11482.40',
        monthlyEquivalent: '4083.12',
        nextExpectedDate: '2026-10-28',
        anchorDay: 28,
        transactionCount: 37,
        firstDate: '2016-07-28',
        lastDate: '2026-07-28',
        priceHistory: [
          '9876.50',
          '10120.00',
          '9988.15',
          '10405.70',
          '10880.00',
          '10880.05',
          '11020.40',
          '10760.00',
          '11250.95',
          '11482.40',
        ].map((amount, year) => ({
          amount,
          from: `${2016 + year}-07-28`,
          to: year === 4 ? `${2016 + year}-07-28` : `${2017 + year}-04-28`,
          count: year === 4 ? 1 : 4,
        })),
        thisMonth: {paid: [], due: [{date: '2026-10-28', amount: '12249.36', late: false}]},
      }),
      recurringSeries({
        key: key(13),
        name: 'Example Overseas Hosting',
        currency: 'USD',
        typicalAmount: '19.00',
        latestAmount: '19.00',
        monthlyEquivalent: null,
        priceHistory: [
          {amount: '21.50', from: '2026-04-09', to: '2026-04-09', count: 1},
          {amount: '19.00', from: '2026-05-09', to: '2026-10-09', count: 6},
        ],
        lastDate: '2026-10-09',
        nextExpectedDate: '2026-11-09',
        anchorDay: 9,
        thisMonth: {paid: [{date: '2026-10-09', amount: null}], due: []},
        nextMonth: {paid: [], due: [{date: '2026-11-09', amount: null, late: false}]},
      }),
      recurringSeries({
        key: key(14),
        name: '東京ガス株式会社',
        typicalAmount: '88.00',
        latestAmount: '88.00',
        monthlyEquivalent: '88.00',
        nextExpectedDate: '2026-09-30',
        anchorDay: 30,
        flags: ['LATE'],
        thisMonth: {
          paid: [],
          due: [
            {date: '2026-09-30', amount: '88.00', late: true},
            {date: '2026-10-30', amount: '88.00', late: false},
          ],
        },
      }),
      recurringSeries({
        key: key(15),
        name: 'Q',
        typicalAmount: '1.00',
        latestAmount: '1.00',
        monthlyEquivalent: '1.00',
        nextExpectedDate: '2026-10-31',
        anchorDay: 31,
        thisMonth: {paid: [], due: [{date: '2026-10-31', amount: '1.00', late: false}]},
      }),
      recurringSeries({
        key: key(18),
        name: 'ExampleWasserversorgungsZweckverbandOberallgäuNiederbayern',
        bankAccountId: SLOW_BANK_ACCOUNT,
        typicalAmount: '1234.56',
        latestAmount: '1234.56',
        monthlyEquivalent: '1234.56',
        nextExpectedDate: '2026-10-13',
        anchorDay: 13,
        thisMonth: {paid: [], due: [{date: '2026-10-13', amount: '1234.56', late: false}]},
      }),
      recurringSeries({
        key: key(16),
        name: 'Example Discontinued Magazine Subscription Ltd',
        status: 'ENDED',
        lastDate: '2026-03-03',
      }),
      recurringSeries({
        key: key(19),
        name: 'Example International Broadcasting Company B.V. Television Department',
        typicalAmount: '98765.43',
        latestAmount: '98765.43',
        monthlyEquivalent: '98765.43',
        status: 'ENDED',
        lastDate: '2026-10-10',
        cancellation: {
          on: '2025-12-28',
          paidSince: ['2026-08-10', '2026-09-10', '2026-10-10'].map((date, index) => ({
            id: `00000000-0000-4000-8000-0000000004${index}0`,
            date,
            amount: '98765.43',
          })),
          answered: [],
        },
      }),
      recurringSeries({
        key: key(17),
        name: 'Example Hidden Transfer',
        hidden: true,
        nextExpectedDate: '2026-10-20',
      }),
      ...onTheFirst,
      ...onOneDay,
      ...more,
    ],
    [
      recurringSeries({
        key: key(20),
        name: 'Example International Holdings Netherlands B.V. Payroll Department',
        direction: 'INCOME',
        typicalAmount: '123456.78',
        latestAmount: '123456.78',
        monthlyEquivalent: '123456.78',
        priceHistory: [
          {amount: '99999.99', from: '2026-04-03', to: '2026-06-03', count: 3},
          {amount: '123456.78', from: '2026-07-03', to: '2026-09-03', count: 3},
        ],
        category: 'INCOME',
        nextExpectedDate: '2026-10-25',
        anchorDay: 25,
        thisMonth: {paid: [], due: [{date: '2026-10-25', amount: '123456.78', late: false}]},
      }),
    ],
  );
}

export async function mockRecurringPage(page: Page, lists: ScopedRecurringSeriesLists) {
  await mockApi<Account>(
    page,
    '**/accounts/me',
    createAccount({
      id: '00000000-0000-4000-8000-000000000302',
      name: 'Alex Example',
      email: 'user@example.com',
    }),
  );
  await mockApi<ReportingCurrency>(page, '**/reporting-currency', {
    ...SETTLED_REPORTING_CURRENCY,
    currency: lists.expenses.baseCurrency,
  });
  await page.route('**/bank-connections/*/refresh', (route) => route.fulfill({status: 204}));
  await mockBankConnections(page, [MOCK_CONNECTION, SLOW_CONNECTION]);
  await mockApi<DataCoverage>(page, '**/bank-connections/coverage?**', {
    from: '2026-01-01',
    to: '2026-10-14',
    lastCoveredDay: '2026-10-14',
    accounts: [
      {
        bankAccountId: SLOW_BANK_ACCOUNT,
        source: 'sync',
        coveredThrough: '2026-10-12',
        ranges: [{from: '2026-01-01', to: '2026-10-12'}],
      },
    ],
  });
  await page.route('**/recurring-series/expected?**', (route) => {
    const query = new URL(route.request().url()).searchParams;
    return fulfillJson<ScopedRecurringExpectedPayments>(
      route,
      recurringExpected(lists, {from: query.get('from')!, to: query.get('to')!}),
    );
  });
  const all = [...lists.expenses.series, ...lists.income.series];
  await page.route('**/recurring-series/changes?**', (route) =>
    fulfillJson<RecurringChanges>(route, {
      month: new URL(route.request().url()).searchParams.get('month')!,
      changes: all
        .filter((one) => !one.hidden && CHANGED.has(one.key))
        .flatMap((series): RecurringChanges['changes'] => {
          const {key, typicalAmount: amount} = series;
          const fifth = (Number(amount) / 5).toFixed(2);
          return [
            {
              kind: 'PRICE_CHANGE',
              series,
              priceChange: {amount: fifth, since: '2026-10-07'},
              amount,
            },
            {
              kind: 'PRICE_CHANGE',
              series: {...series, key: `${key}-less`},
              priceChange: {amount: `-${fifth}`, since: '2025-12-28'},
              amount,
            },
            {
              kind: 'NEW_SERIES',
              series: {...series, key: `${key}-new`},
              firstDate: '2025-12-28',
              amount,
            },
          ];
        }),
    }),
  );
  const amountOf = (series: RecurringSeries, back: number) => {
    const range = series.amountKind === 'VARIABLE' ? series.amountRange : null;
    if (!range) return series.typicalAmount;
    const low = Number(range.low);
    return (low + ((Number(range.high) - low) * ((back * 5) % 9)) / 8).toFixed(2);
  };
  await page.route('**/bank-transactions?**', (route) => {
    if (!['fetch', 'xhr'].includes(route.request().resourceType())) return route.continue();
    const key = new URL(route.request().url()).searchParams.get('filter[recurringSeriesKey]');
    const series = all.find((entry) => entry.key === key);
    const last = series ? new Date(`${series.lastDate}T00:00:00Z`) : null;
    const transactions = last
      ? Array.from({length: Math.min(series!.transactionCount, 14)}, (_, back) =>
          createBankTransaction({
            id: `00000000-0000-4000-8000-${String(back).padStart(12, '0')}`,
            bookingDate: new Date(
              Date.UTC(last.getUTCFullYear(), last.getUTCMonth() - back, last.getUTCDate()),
            )
              .toISOString()
              .slice(0, 10),
            displayDescription: series!.name,
            amount: `${series!.direction === 'INCOME' ? '' : '-'}${amountOf(series!, back)}`,
            currency: series!.currency,
          }),
        )
      : [];
    return fulfillJson<BankTransactionsResponse>(route, {
      transactions,
      total: transactions.length,
    });
  });
  await page.route('**/recurring-series?**', (route) =>
    fulfillJson<ScopedRecurringSeriesLists>(route, lists),
  );
}
