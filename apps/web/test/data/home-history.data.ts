import type {Page, Route} from '@playwright/test';
import type {
  BankBalanceTrend,
  BankConnection,
  BankTransaction,
  BankTransactionBreakdown,
  BankTransactionBreakdownPart,
  BankTransactionBreakdownPeriod,
  BankTransactionCashFlow,
  BankTransactionReviewCounts,
  BankTransactionSummary,
  BankTransactionTotals,
  BankTransactionsResponse,
  DataCoverage,
  MerchantGroupsResponse,
  MerchantRanking,
  MerchantRankingItem,
  OneOffPurchases,
  PeriodCoverage,
  PeriodSpending,
  RecurringChange,
  RecurringChanges,
  RecurringSeries,
  RecurringSeriesLine,
  RecurringSeriesLists,
  RecurringSummary,
  SpendingPace,
  StandsOut,
  TagWithCount,
} from '@wisp/contracts';

import {fulfillJson, mockBankConnections, mockJson} from '../utils/api-mocks';
import {createAccount} from './account.data';

export const HOME_CONNECTION: BankConnection = {
  id: '00000000-0000-4000-8000-0000000000c1',
  provider: 'enable-banking',
  aspspName: 'Example Bank',
  aspspCountry: 'NL',
  status: 'AUTHORIZED',
  consentValidUntil: '2027-06-01T00:00:00.000Z',
  lastSyncedAt: '2026-11-05T11:00:00.000Z',
  lastSuccessfulSyncAt: '2026-11-05T11:00:00.000Z',
  createdAt: '2026-01-01T00:00:00.000Z',
  lastSyncError: null,
  nextSyncAt: '2026-11-05T17:00:00.000Z',
  syncStatus: 'SUCCEEDED',
  baseCurrency: 'EUR',
  bankAccounts: [
    {
      id: '00000000-0000-4000-8000-0000000000a1',
      name: 'Example Account Holder',
      alias: null,
      details: null,
      currency: 'EUR',
      cashAccountType: null,
      usage: null,
      maskedIdentifier: null,
      currentBalanceAmount: '24300.00',
      currentBalanceInBaseCurrency: '24300.00',
      baseCurrencyRateDate: null,
      currentBalanceType: null,
      balanceUpdatedAt: '2026-11-05T11:00:00.000Z',
      balanceSource: 'bank',
      balanceSourceDate: null,
      bankName: null,
      isActive: true,
      isHidden: false,
      latestBalances: [],
    },
  ],
};

export async function mockSyntheticHome(
  page: Page,
  {
    history = homeHistory(),
    connections = [HOME_CONNECTION],
    reviewCounts = HOME_REVIEW_COUNTS,
    transactionsPerMonth,
    clock = 'fixed',
  }: {
    history?: HomeHistory;
    connections?: BankConnection[] | (() => BankConnection[]);
    reviewCounts?: BankTransactionReviewCounts;
    transactionsPerMonth?: number;
    /** `installed` controls timers too, for specs that run Home's refresh intervals forward. */
    clock?: 'fixed' | 'installed';
  } = {},
) {
  if (clock === 'installed') await page.clock.install({time: HOME_NOW});
  else await page.clock.setFixedTime(HOME_NOW);
  await mockJson(page, '**/accounts/me', createAccount({email: 'owner@example.com'}));
  // The bank synced moments ago (204), so opening Wisp reloads nothing and request counts stay exact.
  await page.route('**/bank-connections/*/refresh', (route) => route.fulfill({status: 204}));
  await mockBankConnections(page, connections);
  await mockJson(page, '**/bank-transactions/review-counts', reviewCounts);
  await mockJson(page, '**/tags', [] satisfies TagWithCount[]);
  // Accounts, a link away, asks which imported accounts may be a synced one.
  await mockJson(page, '**/bank-connections/join-candidates', []);
  await mockHomeHistory(page, history, {transactionsPerMonth});
}

/**
 * A synthetic history for Home, every value made up: from December 2024 to 5 November 2026, €3,000 of income and
 * €2,000 of spending a month, a €4,000 bonus in June 2025 and a €1,500 flight in March 2026, and
 * the running month with only the rent so far. The balance starts at zero, so each month end is the sum of what
 * was kept: €24,300 today, €15,000 at the end of October 2025.
 */
export const HOME_NOW = new Date('2026-11-05T12:00:00.000Z');
export const HOME_TODAY = '2026-11-05';
export const HOME_FIRST_MONTH = '2024-12';

export const USUAL_SPENDING = {
  HOUSING_AND_UTILITIES: 1200,
  GROCERIES: 500,
  SHOPPING: 200,
  TRANSPORTATION: 60,
  ENTERTAINMENT: 30,
  HEALTH: 10,
} as const;

export const BONUS = {month: '2025-06', date: '2025-06-20', amount: 4000};
export const FLIGHT = {month: '2026-03', date: '2026-03-12', amount: 1500};

export type HomeHistoryOptions = {
  spending?: (month: string) => Record<string, number>;
  income?: (month: string) => Record<string, number>;
  sourceLabels?: Record<string, string>;
  sourceLogos?: boolean;
  firstMonth?: string;
  covered?: (month: string) => PeriodCoverage | undefined;
};

const pad = (value: number) => String(value).padStart(2, '0');
const money = (euros: number) => euros.toFixed(2);

export function monthsBetween(from: string, to: string) {
  const months: string[] = [];
  for (let date = new Date(`${from}-01T00:00:00Z`); date.toISOString().slice(0, 7) <= to;) {
    months.push(date.toISOString().slice(0, 7));
    date.setUTCMonth(date.getUTCMonth() + 1);
  }
  return months;
}

const daysIn = (month: string) =>
  new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
const monthEnd = (month: string) =>
  month === HOME_TODAY.slice(0, 7) ? HOME_TODAY : `${month}-${pad(daysIn(month))}`;

export const HOME_MONTHS = monthsBetween(HOME_FIRST_MONTH, HOME_TODAY.slice(0, 7));
const RUNNING = HOME_TODAY.slice(0, 7);

/** Two merchants' groups, which key their sources; any other source has its name as its key and no merchant. */
export const EMPLOYER = `k_${'e1'.repeat(16)}`;
export const BONUS_SOURCE = `k_${'b1'.repeat(16)}`;
/** The employer's logo with `sourceLogos`; the bonus never has one, so it shows its category's icon. */
export const EMPLOYER_LOGO = `/merchant-logos/00000000-0000-4000-8000-0000000000e1/${'e'.repeat(64)}`;
const LOGO_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

const defaultSpending = (month: string): Record<string, number> => {
  if (month === RUNNING) return {HOUSING_AND_UTILITIES: 1200};
  return month === FLIGHT.month ? {...USUAL_SPENDING, TRAVEL: FLIGHT.amount} : {...USUAL_SPENDING};
};
const defaultIncome = (month: string): Record<string, number> => {
  if (month === RUNNING) return {};
  return month === BONUS.month
    ? {[EMPLOYER]: 3000, [BONUS_SOURCE]: BONUS.amount}
    : {[EMPLOYER]: 3000};
};

const sum = (values: Record<string, number>) => Object.values(values).reduce((a, b) => a + b, 0);

export function homeHistory(options: HomeHistoryOptions = {}) {
  const spendingOf = options.spending ?? defaultSpending;
  const incomeOf = options.income ?? defaultIncome;
  const firstMonth = options.firstMonth ?? HOME_FIRST_MONTH;
  const allMonths = monthsBetween(firstMonth, RUNNING);
  const sourceLabels: Record<string, string> = {
    [EMPLOYER]: 'Example Employer',
    [BONUS_SOURCE]: 'Example Bonus',
    ...options.sourceLabels,
  };
  let balance = 0;
  const balances = allMonths.map(
    (month) => (balance += sum(incomeOf(month)) - sum(spendingOf(month))),
  );

  const trend: BankBalanceTrend = {
    baseCurrency: 'EUR',
    interval: 'month',
    periods: allMonths.map((month, index) => ({
      start: `${month}-01`,
      end: monthEnd(month),
      complete: month !== RUNNING,
      total: money(balances[index]),
      accounts: [
        {
          id: '00000000-0000-4000-8000-0000000000a1',
          balance: money(balances[index]),
          ownBalance: money(balances[index]),
        },
      ],
    })),
  };
  const flow: BankTransactionCashFlow = {
    baseCurrency: 'EUR',
    interval: 'month',
    periods: allMonths.map((month) => {
      const income = sum(incomeOf(month));
      const spending = sum(spendingOf(month));
      return {
        start: `${month}-01`,
        end: monthEnd(month),
        complete: month !== RUNNING,
        covered: options.covered?.(month) ?? (month === RUNNING ? 'part' : 'whole'),
        income: money(income),
        spending: money(spending),
        net: money(income - spending),
      };
    }),
  };

  const period = (
    start: string,
    end: string,
    complete: boolean,
    amounts: Record<string, number>,
    labelOf: (key: string) => string,
    looks: (key: string) => Partial<BankTransactionBreakdownPart> = () => ({}),
    // One booking per key and month, so a year counts the months it appears in.
    countOf: (key: string) => number = () => 1,
  ): BankTransactionBreakdownPeriod => ({
    start,
    end,
    complete,
    total: money(sum(amounts)),
    parts: Object.entries(amounts)
      .filter(([, amount]) => amount !== 0)
      .sort(([a, x], [b, y]) => y - x || a.localeCompare(b))
      .map(([key, amount]) => ({
        key,
        label: labelOf(key),
        amount: money(amount),
        count: countOf(key),
        ...looks(key),
      })),
  });
  const add = (into: Record<string, number>, from: Record<string, number>) => {
    for (const [key, amount] of Object.entries(from)) into[key] = (into[key] ?? 0) + amount;
    return into;
  };
  const years = [...new Set(allMonths.map((month) => month.slice(0, 4)))];
  const yearly = (
    of: (month: string) => Record<string, number>,
    labelOf: (key: string) => string,
    looks?: (key: string) => Partial<BankTransactionBreakdownPart>,
  ) =>
    years.map((year) => {
      const months = allMonths.filter((month) => month.startsWith(year));
      const amounts = months.reduce((into, month) => add(into, of(month)), {});
      const last = months[months.length - 1];
      return period(
        `${year}-01-01`,
        last === RUNNING ? HOME_TODAY : `${year}-12-31`,
        last !== RUNNING && !(year === firstMonth.slice(0, 4) && firstMonth !== `${year}-01`),
        amounts,
        labelOf,
        looks,
        (key) => months.filter((month) => (of(month)[key] ?? 0) !== 0).length,
      );
    });
  const monthly = (
    of: (month: string) => Record<string, number>,
    labelOf: (key: string) => string,
    looks?: (key: string) => Partial<BankTransactionBreakdownPart>,
  ) =>
    allMonths.map((month) =>
      period(`${month}-01`, monthEnd(month), month !== RUNNING, of(month), labelOf, looks),
    );
  const category = (key: string) => key;
  const source = (key: string) => sourceLabels[key] ?? key;
  const sourceLooks = (key: string): Partial<BankTransactionBreakdownPart> => ({
    merchantLogoUrl: options.sourceLogos && key === EMPLOYER ? EMPLOYER_LOGO : null,
    category: key === EMPLOYER || key === BONUS_SOURCE ? 'INCOME' : null,
    merchantGroupId: key === EMPLOYER || key === BONUS_SOURCE ? key : null,
  });

  // Day by day, each month's rent lands on the 1st, the rest of its spending on the 15th and its income on the
  // 25th, so day ends meet the month ends above.
  const bookings = allMonths.flatMap((month) => {
    const spending = spendingOf(month);
    const rent = spending.HOUSING_AND_UTILITIES ?? 0;
    return [
      {date: `${month}-01`, amount: -rent},
      {date: `${month}-15`, amount: rent - sum(spending)},
      {date: `${month}-25`, amount: sum(incomeOf(month))},
    ];
  });
  const days = (from: string, to: string) => {
    const all: string[] = [];
    for (let date = new Date(`${from}T00:00:00Z`); date.toISOString().slice(0, 10) <= to;) {
      all.push(date.toISOString().slice(0, 10));
      date.setUTCDate(date.getUTCDate() + 1);
    }
    return all.filter((day) => day >= `${firstMonth}-01`);
  };
  const dayEnds = (from: string, to: string, asOf: string): BankBalanceTrend => ({
    baseCurrency: 'EUR',
    interval: 'day',
    periods: days(from, to).map((day) => {
      const total = money(
        bookings.filter((booking) => booking.date <= day).reduce((a, b) => a + b.amount, 0),
      );
      return {
        start: day,
        end: day,
        complete: day < asOf,
        total,
        accounts: [{id: '00000000-0000-4000-8000-0000000000a1', balance: total, ownBalance: total}],
      };
    }),
  });
  const totalsBetween = (from: string, to: string): BankTransactionTotals => {
    const inRange = bookings.filter(
      (booking) => booking.date >= from && booking.date <= to && booking.amount !== 0,
    );
    const income = inRange.filter((b) => b.amount > 0).reduce((a, b) => a + b.amount, 0);
    const spending = -inRange.filter((b) => b.amount < 0).reduce((a, b) => a + b.amount, 0);
    return {
      baseCurrency: 'EUR',
      income: money(income),
      spending: money(spending),
      net: money(income - spending),
      count: inRange.length,
      excluded: {missingBaseAmount: 0},
    };
  };

  const summaryOf = (month: string, asOf: string): BankTransactionSummary => {
    const through = month === asOf.slice(0, 7) ? asOf : `${month}-${pad(daysIn(month))}`;
    const throughDay = Number(through.slice(8));
    const byDay = (of: string) =>
      Object.fromEntries(
        Object.entries(spendingOf(of)).filter(
          ([key]) => throughDay >= (key === 'HOUSING_AND_UTILITIES' ? 1 : 15),
        ),
      );
    const earlierMonths = monthsBetween(firstMonth, month).slice(-7, -1);
    const baselineMonths = earlierMonths.length < 2 ? [] : earlierMonths;
    const spending = spendingOf(month);
    return {
      month,
      through,
      daysInMonth: daysIn(month),
      baseCurrency: 'EUR',
      totals: {
        spending: money(sum(spending)),
        income: money(sum(incomeOf(month))),
        net: money(sum(incomeOf(month)) - sum(spending)),
        ownTransfers: '0.00',
      },
      excluded: {missingBaseAmount: 0},
      daily: [],
      baseline: {
        months: baselineMonths,
        daily: [],
        spendingByThrough: null,
        spendingRangeByThrough: null,
        incomeByThrough: null,
      },
      categories: Object.entries(spending).map(([category, amount]) => ({
        category: category as BankTransactionSummary['categories'][number]['category'],
        spending: money(amount),
        count: 1,
        baselineAverage:
          baselineMonths.length === 0
            ? null
            : money(
                baselineMonths.reduce((total, of) => total + (byDay(of)[category] ?? 0), 0) /
                  baselineMonths.length,
              ),
      })),
    };
  };

  /** Rent falls on the 1st and the rest on the 15th, so a running month compares with earlier rents only. */
  const spendingBetween = (from: string, to: string) =>
    monthsBetween(from.slice(0, 7), to.slice(0, 7)).reduce(
      (into, month) =>
        add(
          into,
          month < firstMonth || month > RUNNING
            ? {}
            : Object.fromEntries(
                Object.entries(spendingOf(month)).filter(([key]) => {
                  const day = `${month}-${key === 'HOUSING_AND_UTILITIES' ? '01' : '15'}`;
                  return day >= from && day <= to;
                }),
              ),
        ),
      {} as Record<string, number>,
    );
  const periodSpendingOf = (
    interval: PeriodSpending['interval'],
    period: string,
    asOf: string,
  ): PeriodSpending => {
    const at = period.slice(0, interval === 'month' ? 7 : 4);
    const startOf = (key: string) => (interval === 'month' ? `${key}-01` : `${key}-01-01`);
    const endOf = (key: string) =>
      interval === 'month' ? `${key}-${pad(daysIn(key))}` : `${key}-12-31`;
    const end = endOf(at);
    const through = asOf < end ? asOf : end;
    const ended = end < asOf;
    const earlier = (
      interval === 'month'
        ? monthsBetween(firstMonth, at)
        : years.filter((year) => year > firstMonth.slice(0, 4) || firstMonth.endsWith('-01'))
    ).filter((key) => key < at);
    const usual = earlier.slice(interval === 'month' ? -6 : -3);
    const yearBefore = `${Number(at.slice(0, 4)) - 1}${at.slice(4)}`;
    const compared = {
      usual: usual.length < 2 ? null : usual,
      previous: earlier.length === 0 ? null : earlier.slice(-1),
      lastYear: interval === 'month' && earlier.includes(yearBefore) ? [yearBefore] : null,
    };
    const average = (keys: string[], amountOf: (key: string) => number) =>
      money(keys.reduce((total, key) => total + amountOf(key), 0) / keys.length);
    const sameDay = (key: string) =>
      spendingBetween(startOf(key), ended ? endOf(key) : `${key}${through.slice(key.length)}`);
    const against = (amountOf: (key: string) => number) => ({
      usual: compared.usual && average(compared.usual, amountOf),
      previous: compared.previous && average(compared.previous, amountOf),
      lastYear: compared.lastYear && average(compared.lastYear, amountOf),
    });
    const described = (keys: string[] | null) =>
      keys && {
        periods: keys.map(startOf),
        wholePeriod: average(keys, (key) => sum(spendingBetween(startOf(key), endOf(key)))),
      };
    const spending = spendingBetween(startOf(at), through);
    const before = spendingBetween(`${firstMonth}-01`, startOf(at).replace(/-01$/, '-00'));
    return {
      baseCurrency: 'EUR',
      interval,
      start: startOf(at),
      end,
      through,
      firstDate: `${firstMonth}-01`,
      lastCoveredDay: asOf,
      comparisons: {
        usual: described(compared.usual),
        previous: described(compared.previous),
        lastYear: described(compared.lastYear),
      },
      total: {spending: money(sum(spending)), ...against((key) => sum(sameDay(key)))},
      categories: Object.entries(spending)
        .filter(([, amount]) => amount !== 0)
        .sort(
          ([a, x], [b, y]) =>
            Number(a === 'REFUND') - Number(b === 'REFUND') || y - x || a.localeCompare(b),
        )
        .map(([category, amount]) => ({
          category: category as PeriodSpending['categories'][number]['category'],
          count: 1,
          isNew: !before[category],
          spending: money(amount),
          ...(category === 'UNCATEGORIZED' || category === 'REFUND'
            ? {usual: null, previous: null, lastYear: null}
            : against((key) => sameDay(key)[category] ?? 0)),
        })),
    };
  };

  const cumulativeOf = (month: string, throughDay: number) => {
    const spending = spendingOf(month);
    const rent = spending.HOUSING_AND_UTILITIES ?? 0;
    const rest = sum(spending) - rent;
    return Array.from({length: throughDay}, (_, index) => rent + (index + 1 >= 15 ? rest : 0));
  };

  const paceOf = (asOf: string): SpendingPace => {
    const month = asOf.slice(0, 7);
    const throughDay = Number(asOf.slice(8));
    const days = daysIn(month);
    const usualMonths = monthsBetween(firstMonth, month).slice(-7, -1);
    const spent = cumulativeOf(month, throughDay);
    const usualDaily = Array.from({length: days}, (_, index) => {
      const day = index + 1;
      const average =
        usualMonths.reduce(
          (total, of) =>
            total + cumulativeOf(of, Math.min(day, daysIn(of)))[Math.min(day, daysIn(of)) - 1],
          0,
        ) / Math.max(1, usualMonths.length);
      return {day, average: money(average), low: null, high: null};
    });
    return {
      baseCurrency: 'EUR',
      month,
      daysInMonth: days,
      lastCoveredDay: asOf,
      daily: spent.map((cumulative, index) => ({
        day: index + 1,
        spending: money(cumulative - (spent[index - 1] ?? 0)),
        cumulative: money(cumulative),
      })),
      uncovered: [],
      spending: money(spent[throughDay - 1] ?? 0),
      income: money(month === RUNNING ? 0 : sum(incomeOf(month))),
      usual:
        usualMonths.length < 2
          ? null
          : {
              months: usualMonths,
              daily: usualDaily,
              byLastCoveredDay: usualDaily[throughDay - 1].average,
              month: usualDaily[days - 1].average,
            },
    };
  };

  const coverageOf = (asOf: string): DataCoverage => {
    const from = new Date(`${asOf}T00:00:00Z`);
    from.setUTCDate(from.getUTCDate() - 29);
    const start = from.toISOString().slice(0, 10);
    return {
      from: start,
      to: asOf,
      lastCoveredDay: asOf,
      accounts: [
        {
          bankAccountId: '00000000-0000-4000-8000-0000000000a1',
          source: 'sync',
          coveredThrough: asOf,
          ranges: [{from: start, to: asOf}],
        },
      ],
    };
  };

  return {
    trend,
    flow,
    dayEnds,
    totalsBetween,
    summaryOf,
    periodSpendingOf,
    paceOf,
    coverageOf,
    breakdown: {
      year: {
        category: yearly(spendingOf, category),
        source: yearly(incomeOf, source, sourceLooks),
      },
      month: {
        category: monthly(spendingOf, category),
        source: monthly(incomeOf, source, sourceLooks),
      },
    },
    balances,
  };
}

export type HomeHistory = ReturnType<typeof homeHistory>;

const RECURRING_SERIES_BASE = {
  direction: 'EXPENSE',
  cadence: 'MONTHLY',
  amountKind: 'FIXED',
  currency: 'EUR',
  amountRange: null,
  recentPayments: [],
  transactionCount: 12,
  firstDate: '2025-01-01',
  lastDate: '2026-10-01',
  status: 'ACTIVE',
  flags: [],
  priceChange: null,
  priceHistory: null,
  hidden: false,
  continuation: null,
  category: 'HOUSING_AND_UTILITIES',
  merchantLogoUrl: null,
  thisMonth: null,
  nextMonth: null,
} satisfies Partial<RecurringSeries>;

export const RENT_KEY = 'a1'.repeat(16);
export const ENERGY_KEY = 'b2'.repeat(16);
export const PHONE_KEY = 'c3'.repeat(16);

/** Bills of €1,250 and income of €3,000 a month; the energy bill is late. */
export function homeRecurring() {
  const series = (
    key: string,
    name: string,
    amount: string,
    extra: Partial<RecurringSeries> = {},
  ) => ({
    ...RECURRING_SERIES_BASE,
    key,
    name,
    typicalAmount: amount,
    latestAmount: amount,
    monthlyEquivalent: amount,
    nextExpectedDate: '2026-12-01',
    anchorDay: 1,
    ...extra,
  });
  const expenses = [
    series(RENT_KEY, 'Example Landlord', '1200.00', {
      nextExpectedDate: '2026-12-01',
      lastDate: '2026-11-01',
      thisMonth: {paid: [{date: '2026-11-01', amount: '1200.00'}], due: []},
      nextMonth: {paid: [], due: [{date: '2026-12-01', amount: '1200.00', late: false}]},
    }),
    series(ENERGY_KEY, 'Example Energy', '35.00', {
      nextExpectedDate: '2026-11-03',
      anchorDay: 3,
      flags: ['LATE'],
      thisMonth: {paid: [], due: [{date: '2026-11-03', amount: '35.00', late: true}]},
      nextMonth: {paid: [], due: [{date: '2026-12-03', amount: '35.00', late: false}]},
    }),
    series(PHONE_KEY, 'Example Mobile', '15.00', {
      nextExpectedDate: '2026-11-14',
      anchorDay: 14,
      thisMonth: {paid: [], due: [{date: '2026-11-14', amount: '15.00', late: false}]},
      nextMonth: {paid: [], due: [{date: '2026-12-14', amount: '15.00', late: false}]},
    }),
  ];
  const lists: RecurringSeriesLists = {
    expenses: {
      series: expenses,
      monthlyTotal: '1250.00',
      unconvertedCount: 0,
      thisMonth: {month: '2026-11', paid: '1200.00', remaining: '50.00'},
      nextMonth: {month: '2026-12', remaining: '1250.00'},
      baseCurrency: 'EUR',
    },
    income: {
      series: [],
      monthlyTotal: '3000.00',
      unconvertedCount: 0,
      thisMonth: {month: '2026-11', paid: '0.00', remaining: '3000.00'},
      nextMonth: {month: '2026-12', remaining: '0.00'},
      baseCurrency: 'EUR',
    },
  };
  const brief = (item: RecurringSeries) => ({
    key: item.key,
    name: item.name,
    direction: item.direction,
    nextExpectedDate: item.nextExpectedDate,
    typicalAmount: item.typicalAmount,
    amountKind: item.amountKind,
    currency: item.currency,
    category: item.category,
    merchantLogoUrl: item.merchantLogoUrl,
    flags: item.flags,
  });
  const summary: RecurringSummary = {
    expenseMonthlyTotal: '1250.00',
    incomeMonthlyTotal: '3000.00',
    expenseThisMonth: lists.expenses.thisMonth,
    incomeThisMonth: lists.income.thisMonth,
    upcoming: [expenses[1], expenses[2], expenses[0]].map(brief),
    flagged: [expenses[1]].map(brief),
    expenseUnconvertedCount: 0,
    incomeUnconvertedCount: 0,
    baseCurrency: 'EUR',
  };
  return {lists, summary};
}

/**
 * Two to review and one failed: 3 rows need the owner, the Transactions badge.
 */
export const HOME_REVIEW_COUNTS: BankTransactionReviewCounts = {
  needsReview: 2,
  categorizationFailed: 1,
  categorizing: 5,
  missingBaseAmount: 3,
  uncategorized: 3,
  waiting: 0,
  waitingUntil: null,
  waitingLast: null,
};

export const NO_STANDS_OUT: StandsOut = {baseCurrency: 'EUR', month: '2026-11', items: []};
export const GYM_KEY = 'e5'.repeat(16);

export const seriesLine = (key: string, name: string, amount: string): RecurringSeriesLine => ({
  key,
  name,
  direction: 'EXPENSE',
  currency: 'EUR',
  amountKind: 'FIXED',
  typicalAmount: amount,
  latestAmount: amount,
  category: 'SERVICES',
  merchantLogoUrl: null,
});

/** `id`: two hexadecimal digits of its own. */
export const oneOffPurchase = (id: string, values: Partial<BankTransaction>): BankTransaction => ({
  ...monthTransactions('2026-11', 1).transactions[0],
  id: `00000000-0000-4000-8000-0000000009${id}`,
  ...values,
});

/** Answers Insights' two lists of a period: its one-off purchases and, for a month, what changed in its bills. */
export async function mockPeriodLists(
  page: Page,
  {
    purchases = () => [],
    changes = () => [],
  }: {
    /** `period`: its first day. */
    purchases?: (interval: OneOffPurchases['interval'], period: string) => BankTransaction[];
    /** `month`: `YYYY-MM`. */
    changes?: (month: string) => RecurringChange[];
  },
) {
  await page.route('**/bank-transactions/one-off-purchases?**', (route) => {
    const interval = params(route).get('interval') as OneOffPurchases['interval'];
    const start = params(route).get('period')!;
    return fulfillJson(route, {
      ...{baseCurrency: 'EUR', interval, start, end: start, through: start},
      purchases: purchases(interval, start),
    } satisfies OneOffPurchases);
  });
  await page.route('**/recurring-series/changes?**', (route) => {
    const month = params(route).get('month')!;
    return fulfillJson(route, {month, changes: changes(month)} satisfies RecurringChanges);
  });
}

/** One line of every kind but a category below its usual, which Wisp tells only from the 20th. */
export function homeStandsOut(): StandsOut {
  return {
    baseCurrency: 'EUR',
    month: '2026-11',
    items: [
      {
        kind: 'CATEGORY_ABOVE',
        category: 'SHOPPING',
        spending: '310.00',
        usual: '190.00',
        through: '2026-11-05',
      },
      {
        kind: 'PRICE_RISE',
        series: seriesLine(PHONE_KEY, 'Example Mobile', '15.00'),
        priceChange: {amount: '2.50', since: '2026-10-14'},
      },
      {
        kind: 'NEW_SERIES',
        series: seriesLine(GYM_KEY, 'Example Gym', '20.50'),
        firstDate: '2026-10-20',
      },
      {
        kind: 'ONE_OFF',
        transaction: oneOffPurchase('f1', {
          date: '2026-11-02',
          displayDescription: 'Example Furniture',
          amount: '-560.00',
          currency: 'USD',
          amountInBaseCurrency: '-480.00',
          category: 'SHOPPING',
        }),
      },
    ],
  };
}

export const MARKET_ID = `k_${'d4'.repeat(16)}`;

const NOT_COMPARED = {usual: null, previous: null, lastYear: null};

/** A ranked merchant with no earlier periods to compare with, unless `extra` says so. */
export const rankedMerchant = (
  id: string,
  name: string,
  spending: string,
  extra: Partial<MerchantRankingItem> = {},
): MerchantRankingItem => ({
  id,
  name,
  kind: 'MERCHANT',
  logoUrl: null,
  logoColor: null,
  count: 1,
  mainCategory: null,
  isNew: false,
  spending,
  ...NOT_COMPARED,
  ...extra,
});

/** The ranking of `merchants`, biggest first, as the API pages it. */
export function rankingPage(
  merchants: MerchantRankingItem[],
  query: URLSearchParams,
): MerchantRanking {
  const period = query.get('period') ?? '';
  const offset = Number(query.get('offset') ?? 0);
  return {
    baseCurrency: 'EUR',
    interval: (query.get('interval') ?? 'month') as MerchantRanking['interval'],
    start: period,
    end: period,
    through: period,
    comparedPeriods: NOT_COMPARED,
    spending: money(merchants.reduce((total, {spending}) => total + Number(spending), 0)),
    merchants: merchants.slice(offset, offset + Number(query.get('limit') ?? 50)),
    total: merchants.length,
  };
}

export const homeRanking = (query: URLSearchParams) =>
  rankingPage(
    [
      rankedMerchant(`k_${'e5'.repeat(16)}`, 'Example Landlord', '1200.00', {
        mainCategory: 'HOUSING_AND_UTILITIES',
      }),
      rankedMerchant(MARKET_ID, 'Example Market', '500.00', {count: 9, mainCategory: 'GROCERIES'}),
    ],
    query,
  );

export function monthTransactions(
  month: string,
  count: number,
  page?: {index: number; size: number},
): BankTransactionsResponse {
  const transactions = Array.from({length: count}, (_, index) => {
    const day = `${month}-${pad(Math.max(1, 28 - index))}`;
    return {
      id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
      date: day,
      transactionDate: day,
      bookingDate: day,
      valueDate: day,
      description: `Example Shop ${index + 1}`,
      displayDescription: `Example Shop ${index + 1}`,
      merchantLogoUrl: null,
      merchantGroupId: null,
      counterpartyName: null,
      amount: '-10.00',
      currency: 'EUR',
      creditDebitIndicator: 'DBIT',
      direction: 'EXPENSE',
      transactionType: 'CARD_PAYMENT',
      transactionStatus: 'BOOK',
      category: 'SHOPPING',
      categoryStatus: 'COMPLETED',
      categorySource: 'AI',
      financialEventType: null,
      financialEventSource: null,
      financialEventRuleVersion: null,
      cashFlowTreatment: 'EXPENSE',
      ownTransfer: null,
      ownTransferOverride: null,
      currencyExchangeCounterpart: null,
      note: null,
      tags: [],
      categoryConfidence: null,
      providerTransactionDescription: null,
      merchantCategoryCode: null,
      remittanceInformation: null,
      balanceAfterAmount: null,
      balanceAfterCurrency: null,
      instructedAmount: null,
      instructedCurrency: null,
      exchangeRate: null,
      exchangeRateUnitCurrency: null,
      exchangeRateType: null,
      amountInBaseCurrency: '-10.00',
      baseAmountMethod: null,
      baseAmountRateDate: null,
      referenceNumber: null,
      referenceNumberScheme: null,
      bankName: 'Example Bank',
      bankCountry: 'NL',
      bankAccountName: 'Main account',
      bankAccountAlias: null,
      bankAccountId: '00000000-0000-4000-8000-0000000000a1',
    } as unknown as BankTransaction;
  });
  return {
    transactions: page
      ? transactions.slice(page.index * page.size, (page.index + 1) * page.size)
      : transactions,
    total: count,
  };
}

const params = (route: Route) => new URL(route.request().url()).searchParams;

export async function mockHistoryEndpoints(page: Page, history: HomeHistory = homeHistory()) {
  await page.route('**/bank-transactions/balance-trend?**', (route) => {
    const query = params(route);
    return fulfillJson(
      route,
      query.get('interval') === 'day'
        ? history.dayEnds(query.get('from')!, query.get('to')!, query.get('asOf')!)
        : history.trend,
    );
  });
  await page.route('**/bank-transactions/totals?**', (route) => {
    const query = params(route);
    return fulfillJson(
      route,
      history.totalsBetween(query.get('filter[date][from]')!, query.get('filter[date][to]')!),
    );
  });
  await page.route('**/bank-transactions/cash-flow?**', (route) =>
    fulfillJson(route, history.flow),
  );
  await page.route('**/bank-transactions/summary?**', (route) =>
    fulfillJson(route, history.summaryOf(params(route).get('month')!, params(route).get('asOf')!)),
  );
  await page.route('**/bank-transactions/period-spending?**', (route) =>
    fulfillJson(
      route,
      history.periodSpendingOf(
        params(route).get('interval') as PeriodSpending['interval'],
        params(route).get('period')!,
        params(route).get('asOf')!,
      ),
    ),
  );
  await page.route('**/bank-transactions/spending-pace?**', (route) =>
    fulfillJson(route, history.paceOf(params(route).get('asOf')!)),
  );
  await page.route('**/bank-connections/coverage?**', (route) =>
    fulfillJson(route, history.coverageOf(params(route).get('asOf')!)),
  );
  await page.route('**/bank-transactions/breakdown?**', (route) => {
    const interval = params(route).get('interval') as 'year' | 'month';
    const by = params(route).get('by') as 'category' | 'source';
    return fulfillJson(route, {
      baseCurrency: 'EUR',
      interval,
      by,
      periods: history.breakdown[interval][by],
    } satisfies BankTransactionBreakdown);
  });
}

export async function mockHomeHistory(
  page: Page,
  history: HomeHistory = homeHistory(),
  {transactionsPerMonth = 15}: {transactionsPerMonth?: number} = {},
) {
  await mockHistoryEndpoints(page, history);
  await mockJson(page, '**/bank-transactions/stands-out?**', NO_STANDS_OUT);
  const recurring = homeRecurring();
  await page.route('**/recurring-series/summary?**', (route) =>
    fulfillJson(route, recurring.summary),
  );
  await page.route('**/recurring-series?**', (route) => fulfillJson(route, recurring.lists));
  await page.route('**/merchants/ranking?**', (route) =>
    fulfillJson(route, homeRanking(params(route))),
  );
  // Insights' top merchants of a period; specs that open a merchant answer their own.
  await page.route('**/merchants?**', (route) =>
    fulfillJson(route, {
      baseCurrency: 'EUR',
      merchants: [],
      total: 0,
    } satisfies MerchantGroupsResponse),
  );
  await page.route('**/bank-transactions?**', (route) => {
    if (!['fetch', 'xhr'].includes(route.request().resourceType())) return route.continue();
    const from = params(route).get('filter[date][from]');
    const pagination = {
      index: Number(params(route).get('pagination[pageIndex]') ?? 0),
      size: Number(params(route).get('pagination[pageSize]') ?? transactionsPerMonth),
    };
    // Without a date, the newest transactions: Home's recent list, from last month.
    return fulfillJson(
      route,
      monthTransactions(
        from ? from.slice(0, 7) : HOME_MONTHS[HOME_MONTHS.length - 2],
        transactionsPerMonth,
        pagination,
      ),
    );
  });
}

export async function mockSourceLogo(page: Page) {
  await page.route(`**${EMPLOYER_LOGO}/mask-v3`, (route) =>
    route.fulfill({status: 200, contentType: 'image/png', body: LOGO_PNG}),
  );
}
