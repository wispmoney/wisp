import type {Page} from '@playwright/test';
import {
  type Account,
  type BankConnection,
  type BankImportList,
  type BankTransactionsResponse,
  type DataCoverage,
  type ImportReminderList,
  type ScopedRecurringSeriesLists,
  type ScopedStandsOut,
  type StandsOutItem,
  TAG_COLORS,
  TAG_NAME_MAX_LENGTH,
  type TagWithCount,
} from '@wisp/contracts';

import {API_URL} from '../fixtures';
import {fulfillJson, mockApi} from '../utils/api-mocks';
import {createAccount} from './account.data';
import {
  BONUS_SOURCE,
  HOME_CONNECTION,
  HOME_NOW,
  USUAL_SPENDING,
  homeHistory,
  homeRecurring,
  homeStandsOut,
  monthTransactions,
  rankedMerchant,
} from './home-history.data';

export const LONG_SOURCE = 'Example International Holdings Netherlands B.V. Payroll Department';
export const SCALE = 1000;
export const FIRST_MONTH = '2007-01';

export function worstCase() {
  const spending = (month: string): Record<string, number> => {
    const base: Record<string, number> =
      month === '2026-11' ? {HOUSING_AND_UTILITIES: 1200} : {...USUAL_SPENDING};
    if (month === '2026-03') base.TRAVEL = 1500;
    if (month === '2025-09') Object.assign(base, {SHOPPING: 2600, HEALTH: 900});
    return Object.fromEntries(Object.entries(base).map(([key, value]) => [key, value * SCALE]));
  };
  const income = (month: string): Record<string, number> => {
    if (month === '2026-11') return {};
    const sources: Record<string, number> = {[LONG_SOURCE]: 2900 * SCALE};
    for (let index = 1; index <= 39; index++) sources[`Example Source ${index}`] = index * 10;
    if (month === '2025-06') sources[BONUS_SOURCE] = 4000 * SCALE;
    return sources;
  };
  const history = homeHistory({spending, income, firstMonth: FIRST_MONTH});
  const paceOf = history.paceOf;
  history.paceOf = (asOf, period) => {
    const pace = paceOf(asOf, period);
    const refund = 1_500_000;
    const ids = worstConnections()[0].bankAccounts.map(({id}) => id);
    return {
      ...pace,
      uncovered: [{from: 2, to: 3}],
      scope: {
        ...pace.scope,
        bankAccountIds: ids,
        heldBackBy: ids.slice(0, 2).map((bankAccountId) => ({
          bankAccountId,
          coveredThrough: pace.scope.through ?? pace.start,
        })),
        outOfDate: [{bankAccountId: ids[2], coveredThrough: '2025-09-28'}],
        newAccounts: [{bankAccountId: ids[3], coveredFrom: pace.start}],
        missingDays: [{bankAccountId: ids[4], from: pace.start, to: pace.start}],
      },
      daily: pace.daily.map((day) => ({
        ...day,
        spending: day.day === 1 ? (Number(day.spending) - refund).toFixed(2) : day.spending,
        cumulative: (Number(day.cumulative) - refund).toFixed(2),
      })),
    };
  };
  return history;
}

export const worstConnections = (): BankConnection[] => [
  {
    ...HOME_CONNECTION,
    status: 'EXPIRED',
    syncStatus: 'EXPIRED',
    lastSuccessfulSyncAt: '2025-09-28T11:00:00.000Z',
    aspspName: 'Example Cooperative Savings and Loan Association of the Netherlands',
    bankAccounts: Array.from({length: 6}, (_, index) => ({
      ...HOME_CONNECTION.bankAccounts[0],
      id: `00000000-0000-4000-8000-0000000000b${index}`,
      name: `Example Joint Household Account With A Very Long Name Number ${index + 1}`,
      currentBalanceAmount: '48123456.78',
      currentBalanceInBaseCurrency: '48123456.78',
    })),
  },
  {
    ...HOME_CONNECTION,
    id: '00000000-0000-4000-8000-0000000000c2',
    consentValidUntil: new Date(HOME_NOW.getTime() + 6 * 24 * 60 * 60 * 1000).toISOString(),
    aspspName: 'Example Cooperative Savings and Loan Association of Luxembourg',
    bankAccounts: [],
  },
  {
    ...HOME_CONNECTION,
    id: '00000000-0000-4000-8000-0000000000c3',
    aspspName: UNBROKEN_BANK,
    bankAccounts: [{...HOME_CONNECTION.bankAccounts[0], id: AWAITED_ACCOUNT}],
  },
];

export const UNBROKEN_BANK = 'Landessparkassenverbandsgirozentralengesellschaft';
const AWAITED_ACCOUNT = '00000000-0000-4000-8000-0000000000d1';

export const LONG_PAYEE =
  'Example Municipal Water, Waste and Energy Services Cooperative Netherlands';

export async function mockWorstHome(page: Page) {
  await mockApi<Account>(
    page,
    '**/accounts/me',
    createAccount({
      name: 'Maximiliaan-Bartholomeus Wiśniewska-Kowalczyk',
      email: 'owner@example.com',
    }),
  );
  const accounts = worstConnections()[0].bankAccounts;
  await mockApi<BankImportList>(page, `${API_URL}/bank-imports`, {imports: [], mapper: false});
  await mockApi<ImportReminderList>(page, `${API_URL}/import-reminders`, {
    reminders: accounts.map(({id}, index) => ({
      bankAccountId: id,
      lastImportedAt: index < 2 ? '2015-11-23T10:00:00.000Z' : '2026-11-01T10:00:00.000Z',
      outOfDate: index < 2,
      day: null,
      paused: false,
      nextEmailDate: null,
    })),
  });
  const recurring = homeRecurring();
  const long = <T extends {name: string; typicalAmount: string}>(series: T) => ({
    ...series,
    name: LONG_PAYEE,
    typicalAmount: '48123.45',
  });
  const bill = recurring.expenses.series[2];
  recurring.expenses.series = Array.from({length: 10}, (_, index) =>
    long({
      ...bill,
      key: `${index}`.padStart(32, 'f'),
      currency: index === 2 ? 'RON' : 'EUR',
      amountKind: index === 3 ? 'VARIABLE' : 'FIXED',
      thisMonth: {
        paid: [],
        due: [
          {date: `2026-11-${String(4 + index).padStart(2, '0')}`, amount: null, late: index === 0},
        ],
      },
    }),
  );
  recurring.expenses.series.unshift({
    ...recurring.expenses.series[1],
    key: 'e'.repeat(32),
    bankAccountId: AWAITED_ACCOUNT,
    thisMonth: {paid: [], due: [{date: '2026-11-03', amount: null, late: false}]},
  });
  const coverage = homeHistory().coverageOf('2026-11-05');
  await mockApi<DataCoverage>(page, '**/bank-connections/coverage?**', {
    ...coverage,
    accounts: [
      ...coverage.accounts,
      {...coverage.accounts[0], bankAccountId: AWAITED_ACCOUNT, coveredThrough: '2026-11-01'},
    ],
  });
  await page.route('**/recurring-series?**', (route) =>
    fulfillJson<ScopedRecurringSeriesLists>(route, recurring),
  );
  const standsOut = homeStandsOut();
  await mockApi<ScopedStandsOut>(page, '**/bank-transactions/stands-out?**', {
    ...standsOut,
    items: standsOut.items.map((item): StandsOutItem => {
      if ('category' in item)
        return {
          ...item,
          category: 'HOUSING_AND_UTILITIES',
          spending: '48123456.78',
          usual: '1234567.89',
        };
      if (item.kind === 'ONE_OFF')
        return {
          ...item,
          transaction: {
            ...item.transaction,
            displayDescription: LONG_PAYEE,
            amountInBaseCurrency: '-48123456.78',
            category: 'HOUSING_AND_UTILITIES',
          },
        };
      const series = {
        ...item.series,
        name: LONG_PAYEE,
        currency: 'RON',
        latestAmount: '48123.45',
        typicalAmount: '48123.45',
      };
      return item.kind === 'PRICE_RISE'
        ? {
            ...item,
            series,
            priceChange: {...item.priceChange, amount: '12345.67'},
            amount: '48123.45',
          }
        : {...item, series};
    }),
  });
  await page.route('**/bank-transactions?**', (route) => {
    if (new URL(route.request().url()).searchParams.has('filter[date][from]'))
      return route.fallback();
    const newest = monthTransactions('2026-11', 20);
    return fulfillJson<BankTransactionsResponse>(route, {
      ...newest,
      total: 48_210,
      transactions: newest.transactions.map((transaction) => ({
        ...transaction,
        displayDescription: LONG_PAYEE,
        description: LONG_PAYEE,
        amount: '-48123456.78',
        amountInBaseCurrency: '-48123456.78',
      })),
    });
  });
}

export function worstInsights() {
  const base = worstCase();
  const extra = [
    'HOME_IMPROVEMENT',
    'EATING_OUT',
    'PERSONAL_CARE',
    'EDUCATION',
    'GIFTS_AND_DONATIONS',
    'FEES',
    'INSURANCE',
    'TAXES_AND_GOVERNMENT',
    'LOANS_AND_DEBT',
    'SERVICES',
    'CASH_WITHDRAWAL',
    'UNCATEGORIZED',
  ];
  const amountsOf = (periods: typeof base.breakdown.month.category, month: string) =>
    Object.fromEntries(
      (periods.find((period) => period.start.startsWith(month))?.parts ?? []).map((part) => [
        part.key,
        Number(part.amount),
      ]),
    );
  return homeHistory({
    spending: (month) => {
      const amounts = amountsOf(base.breakdown.month.category, month);
      extra.forEach((key, index) => (amounts[key] = (index + 1) * 7 * SCALE));
      amounts.ENTERTAINMENT = -15;
      return amounts;
    },
    income: (month) => amountsOf(base.breakdown.month.source, month),
    sourceLabels: Object.fromEntries(
      base.breakdown.month.source[0].parts.map((part) => [part.key, part.label]),
    ),
    firstMonth: FIRST_MONTH,
  });
}

export const FREE_TEXT = [
  'W'.repeat(40),
  'Shared with flatmates, split every month',
  'Renovation of the kitchen and bathroom 2026',
  'Überweisungen für die Ferienwohnung',
  '日本旅行と東京での出張費用',
  'مشتريات منزلية',
  'Work expenses to claim back',
  'Lisbon',
];
export const HUGE_CHANGE = {
  isNew: false,
  usual: '1234567.89',
  previous: '1234567.89',
  lastYear: null,
};

export const worstRanking = Array.from({length: 1214}, (_, index) =>
  rankedMerchant(
    `k_${String(index + 1).padStart(32, '0')}`,
    index % 3 === 0 ? FREE_TEXT[index % 8].repeat(3) : FREE_TEXT[index % 8],
    (9_876_543.21 - index * 1000).toFixed(2),
    HUGE_CHANGE,
  ),
);
export const worstTags: TagWithCount[] = Array.from({length: 12}, (_, index) => ({
  id: `00000000-0000-4000-8000-00000000f${String(index).padStart(3, '0')}`,
  name: FREE_TEXT[index % 8].slice(0, TAG_NAME_MAX_LENGTH),
  color: TAG_COLORS[index % TAG_COLORS.length],
  transactionCount: 99_999 - index,
}));
