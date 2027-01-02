import type {Page, Route} from '@playwright/test';
import type {
  Account,
  BankAccountJoinCandidate,
  BankConnection,
  BankConnectionAspsp,
  BankLogo,
  BankTransaction,
  BankTransactionBreakdownPart,
  BankTransactionReviewCounts,
  BankTransactionTotals,
  BankTransactionsResponse,
  ComparedPace,
  DataCoverage,
  MerchantGroupsResponse,
  MerchantRankingItem,
  PeriodCoverage,
  RecurringSeries,
  RecurringSeriesLine,
  ScopedBankBalanceTrend,
  ScopedBankTransactionBreakdown,
  ScopedBankTransactionBreakdownPeriod,
  ScopedBankTransactionCashFlow,
  ScopedBankTransactionSummary,
  ScopedMerchantRanking,
  ScopedPeriodSpending,
  ScopedRecurringSeriesLists,
  ScopedSpendingPace,
  ScopedStandsOut,
  SpendingPaceCategory,
  TagWithCount,
} from '@wisp/contracts';

import {fulfillJson, mockApi, mockBankConnections} from '../utils/api-mocks';
import {bankLogoPath} from '../utils/bank-connections';
import {createAccount} from './account.data';
import {ofTwelveMonths} from './recurring.data';
import {askedPeriod, reportScope} from './report-scope.data';

const HOME_ACCOUNT_ID = '00000000-0000-4000-8000-0000000000a1';
const homeScope = (from: string, through: string | null) =>
  reportScope(from, through, [HOME_ACCOUNT_ID]);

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
  nextSyncAt: '2026-11-05T17:00:00.000Z',
  syncStatus: 'SUCCEEDED',
  baseCurrency: 'EUR',
  bankAccounts: [
    {
      id: HOME_ACCOUNT_ID,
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

export const WIDE_LOGO =
  'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 40"><rect width="160" height="40"/></svg>';

const bankWithLogo = ({aspspName, aspspCountry}: BankConnection): BankConnectionAspsp => ({
  name: aspspName,
  country: aspspCountry,
  logo: {metadataUrl: bankLogoPath(aspspName, aspspCountry)},
});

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
    clock?: 'fixed' | 'installed';
  } = {},
) {
  if (clock === 'installed') await page.clock.install({time: HOME_NOW});
  else await page.clock.setFixedTime(HOME_NOW);
  await mockApi<Account>(page, '**/accounts/me', createAccount({email: 'owner@example.com'}));
  await page.route('**/bank-connections/*/refresh', (route) => route.fulfill({status: 204}));
  await mockBankConnections(page, connections);
  await mockApi<BankTransactionReviewCounts>(
    page,
    '**/bank-transactions/review-counts',
    reviewCounts,
  );
  await mockApi<TagWithCount[]>(page, '**/tags', []);
  await mockApi<BankConnectionAspsp[]>(
    page,
    '**/bank-connections/aspsps',
    (typeof connections === 'function' ? connections() : connections).map(bankWithLogo),
  );
  await mockApi<BankLogo>(page, '**/bank-connections/aspsps/logos/**', {url: WIDE_LOGO});
  await mockApi<BankAccountJoinCandidate[]>(page, '**/bank-connections/join-candidates', []);
  await mockHomeHistory(page, history, {transactionsPerMonth});
}

export const HOME_NOW = new Date('2026-11-05T12:00:00.000Z');
const HOME_TODAY = '2026-11-05';
const HOME_FIRST_MONTH = '2024-12';

export const USUAL_SPENDING = {
  HOUSING_AND_UTILITIES: 1200,
  GROCERIES: 500,
  SHOPPING: 200,
  TRANSPORTATION: 60,
  ENTERTAINMENT: 30,
  HEALTH: 10,
} as const;

const BONUS = {month: '2025-06', date: '2025-06-20', amount: 4000};
const FLIGHT = {month: '2026-03', date: '2026-03-12', amount: 1500};

export type HomeHistoryOptions = {
  spending?: (month: string) => Record<string, number>;
  income?: (month: string) => Record<string, number>;
  sourceLabels?: Record<string, string>;
  firstMonth?: string;
  covered?: (month: string) => PeriodCoverage | undefined;
  balanceTrendThrough?: string;
};

const pad = (value: number) => String(value).padStart(2, '0');
const money = (euros: number) => euros.toFixed(2);

function monthsBetween(from: string, to: string) {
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

const HOME_MONTHS = monthsBetween(HOME_FIRST_MONTH, HOME_TODAY.slice(0, 7));
const RUNNING = HOME_TODAY.slice(0, 7);

const EMPLOYER = `k_${'e1'.repeat(16)}`;
export const BONUS_SOURCE = `k_${'b1'.repeat(16)}`;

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

  const trendPeriods: ScopedBankBalanceTrend['periods'] = allMonths.flatMap((month, index) =>
    options.balanceTrendThrough && month > options.balanceTrendThrough.slice(0, 7)
      ? []
      : [
          {
            start: `${month}-01`,
            end: options.balanceTrendThrough?.startsWith(month)
              ? options.balanceTrendThrough
              : monthEnd(month),
            complete: month !== RUNNING && !options.balanceTrendThrough?.startsWith(month),
            total: money(balances[index]),
            unknownBalances: 0,
            accounts: [
              {
                id: HOME_ACCOUNT_ID,
                balance: money(balances[index]),
                ownBalance: money(balances[index]),
                unknown: false,
              },
            ],
          },
        ],
  );
  const trend: ScopedBankBalanceTrend = {
    baseCurrency: 'EUR',
    interval: 'month',
    periods: trendPeriods,
    knownDays: {
      from: `${firstMonth}-01`,
      to: trendPeriods[trendPeriods.length - 1]?.end ?? `${firstMonth}-01`,
    },
    scope: homeScope(`${firstMonth}-01`, trendPeriods[trendPeriods.length - 1]?.end ?? null),
  };
  const flow: ScopedBankTransactionCashFlow = {
    baseCurrency: 'EUR',
    interval: 'month',
    scope: homeScope(`${firstMonth}-01`, HOME_TODAY),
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
        excluded: {missingBaseAmount: 0},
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
    countOf: (key: string) => number = () => 1,
  ): ScopedBankTransactionBreakdownPeriod => ({
    start,
    end,
    complete,
    total: money(sum(amounts)),
    excluded: {missingBaseAmount: 0},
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
    merchantLogoUrl: null,
    category: key === EMPLOYER || key === BONUS_SOURCE ? 'INCOME' : null,
    merchantGroupId: key === EMPLOYER || key === BONUS_SOURCE ? key : null,
  });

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
  const dayEnds = (from: string, to: string, asOf: string): ScopedBankBalanceTrend => ({
    baseCurrency: 'EUR',
    interval: 'day',
    knownDays: {from: `${firstMonth}-01`, to},
    scope: homeScope(from, to),
    periods: days(from, to).map((day) => {
      const total = money(
        bookings.filter((booking) => booking.date <= day).reduce((a, b) => a + b.amount, 0),
      );
      return {
        start: day,
        end: day,
        complete: day < asOf,
        total,
        unknownBalances: 0,
        accounts: [{id: HOME_ACCOUNT_ID, balance: total, ownBalance: total, unknown: false}],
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
    interval: ScopedPeriodSpending['interval'],
    period: string,
    asOf: string,
  ): ScopedPeriodSpending => {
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
          category: category as ScopedPeriodSpending['categories'][number]['category'],
          count: 1,
          isNew: !before[category] && !/^(UNCATEGORIZED|REFUND)$/.test(category),
          spending: money(amount),
          ...(category === 'UNCATEGORIZED' || category === 'REFUND'
            ? {usual: null, previous: null, lastYear: null}
            : against((key) => sameDay(key)[category] ?? 0)),
        })),
      unspentCategories: Object.keys(before)
        .filter((category) => !spending[category] && !/^(UNCATEGORIZED|REFUND)$/.test(category))
        .map((category) => ({
          category: category as ScopedPeriodSpending['categories'][number]['category'],
          spending: '0.00',
          ...against((key) => sameDay(key)[category] ?? 0),
        })),
      excluded: {missingBaseAmount: 0},
      scope: homeScope(startOf(at), through),
    };
  };

  const cumulativeOf = (month: string, throughDay: number) => {
    const spending = spendingOf(month);
    const rent = spending.HOUSING_AND_UTILITIES ?? 0;
    const rest = sum(spending) - rent;
    return Array.from({length: throughDay}, (_, index) => rent + (index + 1 >= 15 ? rest : 0));
  };

  const comparedPace = (of: string, days: number, throughDay: number): ComparedPace | null => {
    if (of < firstMonth) return null;
    const whole = cumulativeOf(of, daysIn(of));
    const at = (day: number) => money(whole[Math.min(day, whole.length) - 1]);
    return {
      start: `${of}-01`,
      end: `${of}-${pad(daysIn(of))}`,
      daily: Array.from({length: days}, (_, index) => ({
        day: index + 1,
        cumulative: at(index + 1),
      })),
      byThrough: at(throughDay),
      total: at(whole.length),
    };
  };

  const splitOf = (
    start: string,
    through: string,
  ): Pick<ScopedSpendingPace, 'categories' | 'incomeDays'> => {
    const spending = new Map<SpendingPaceCategory['category'], SpendingPaceCategory['days']>();
    const incomeDays: ScopedSpendingPace['incomeDays'] = [];
    days(start, through).forEach((date) => {
      const day = Math.round((Date.parse(date) - Date.parse(start)) / 86_400_000) + 1;
      for (const [key, amount] of Object.entries(spendingBetween(date, date))) {
        const category = key as SpendingPaceCategory['category'];
        if (amount !== 0)
          spending.set(category, [
            ...(spending.get(category) ?? []),
            {day, spending: money(amount)},
          ]);
      }
      const income = sum(incomeOf(date.slice(0, 7)));
      if (date.endsWith('-25') && income > 0) incomeDays.push({day, income: money(income)});
    });
    const total = ({days}: SpendingPaceCategory) =>
      days.reduce((all, one) => all + Number(one.spending), 0);
    return {
      categories: [...spending]
        .map(([category, days]) => ({category, spending: '', days}))
        .map((one) => ({...one, spending: money(total(one))}))
        .sort(
          (a, b) =>
            Number(a.category === 'REFUND') - Number(b.category === 'REFUND') ||
            Number(b.spending) - Number(a.spending) ||
            a.category.localeCompare(b.category),
        ),
      incomeDays,
    };
  };

  const paceOf = (asOf: string, period = asOf): ScopedSpendingPace => {
    const month = period.slice(0, 7);
    const days = daysIn(month);
    const throughDay = month === asOf.slice(0, 7) ? Number(asOf.slice(8)) : days;
    const through = `${month}-${pad(throughDay)}`;
    const earlierMonths = monthsBetween(firstMonth, month).slice(0, -1);
    const usualMonths = earlierMonths.slice(-6);
    const yearBefore = `${Number(month.slice(0, 4)) - 1}${month.slice(4)}`;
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
      interval: 'month',
      start: `${month}-01`,
      end: `${month}-${pad(days)}`,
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
      firstDate: `${firstMonth}-01`,
      excluded: {missingBaseAmount: 0},
      ...splitOf(`${month}-01`, through),
      usual:
        usualMonths.length < 2
          ? null
          : {
              months: usualMonths,
              periods: usualMonths.map((of) => `${of}-01`),
              daily: usualDaily,
              byLastCoveredDay: usualDaily[throughDay - 1].average,
              month: usualDaily[days - 1].average,
            },
      comparisons: {
        previous: earlierMonths.length
          ? comparedPace(earlierMonths[earlierMonths.length - 1], days, throughDay)
          : null,
        lastYear: comparedPace(yearBefore, days, throughDay),
      },
      scope: homeScope(`${month}-01`, through),
    };
  };

  const yearPaceOf = (asOf: string, period: string): ScopedSpendingPace => {
    const year = period.slice(0, 4);
    const months = monthsBetween(`${year}-01`, `${year}-12`);
    const days = months.reduce((total, month) => total + daysIn(month), 0);
    const known = months.filter((month) => month >= firstMonth && `${month}-01` <= asOf);
    const daily = months
      .filter((month) => `${month}-01` <= asOf)
      .flatMap((month) => {
        const through = month === asOf.slice(0, 7) ? Number(asOf.slice(8)) : daysIn(month);
        const spent = known.includes(month)
          ? cumulativeOf(month, through)
          : Array<number>(through).fill(0);
        return spent.map((cumulative, index) => cumulative - (spent[index - 1] ?? 0));
      });
    let total = 0;
    const split = splitOf(`${year}-01-01`, asOf < `${year}-12-31` ? asOf : `${year}-12-31`);
    return {
      ...paceOf(asOf),
      interval: 'year',
      start: `${year}-01-01`,
      end: `${year}-12-31`,
      daysInMonth: days,
      daily: daily.map((spending, index) => ({
        day: index + 1,
        spending: money(spending),
        cumulative: money((total += spending)),
      })),
      spending: money(total),
      ...split,
      income: money(split.incomeDays.reduce((all, {income}) => all + Number(income), 0)),
      usual: null,
      comparisons: {previous: null, lastYear: null},
      scope: homeScope(`${year}-01-01`, asOf < `${year}-12-31` ? asOf : `${year}-12-31`),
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
          bankAccountId: HOME_ACCOUNT_ID,
          source: 'sync',
          coveredFrom: start,
          coveredThrough: asOf,
          ranges: [{from: start, to: asOf}],
          balance: null,
        },
      ],
    };
  };

  return {
    trend,
    flow,
    dayEnds,
    totalsBetween,
    periodSpendingOf,
    paceOf,
    yearPaceOf,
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
  cancellation: null,
  continuation: null,
  category: 'HOUSING_AND_UTILITIES',
  bankAccountId: HOME_ACCOUNT_ID,
  merchantLogoUrl: null,
  thisMonth: null,
  nextMonth: null,
  dueAfterNextMonth: [],
} satisfies Partial<RecurringSeries>;

const RENT_KEY = 'a1'.repeat(16);
const ENERGY_KEY = 'b2'.repeat(16);
const PHONE_KEY = 'c3'.repeat(16);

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
    yearlyEquivalent: ofTwelveMonths(amount),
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
  const lists: ScopedRecurringSeriesLists = {
    expenses: {
      series: expenses,
      monthlyTotal: '1250.00',
      yearlyTotal: '15000.00',
      unconvertedCount: 0,
      thisMonth: {month: '2026-11', paid: '1200.00', remaining: '50.00'},
      nextMonth: {month: '2026-12', remaining: '1250.00'},
      baseCurrency: 'EUR',
    },
    income: {
      series: [],
      monthlyTotal: '3000.00',
      yearlyTotal: '36000.00',
      unconvertedCount: 0,
      thisMonth: {month: '2026-11', paid: '0.00', remaining: '3000.00'},
      nextMonth: {month: '2026-12', remaining: '0.00'},
      baseCurrency: 'EUR',
    },
    scope: homeScope(NOVEMBER.start, HOME_TODAY),
  };
  return lists;
}

export const HOME_REVIEW_COUNTS: BankTransactionReviewCounts = {
  needsReview: 2,
  categorizationFailed: 1,
  categorizing: 5,
  missingBaseAmount: 3,
  uncategorized: 3,
  waiting: 0,
  waitingUntil: null,
  waitingLast: null,
  uncategorizedNewestAt: '2026-11-04T09:00:00.000Z',
};

const NOVEMBER = {
  month: '2026-11',
  interval: 'month',
  start: '2026-11-01',
  end: '2026-11-30',
} as const;

const NO_STANDS_OUT: ScopedStandsOut = {
  baseCurrency: 'EUR',
  ...NOVEMBER,
  items: [],
  scope: homeScope(NOVEMBER.start, HOME_TODAY),
};
const GYM_KEY = 'e5'.repeat(16);

const seriesLine = (key: string, name: string, amount: string): RecurringSeriesLine => ({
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

const oneOffPurchase = (id: string, values: Partial<BankTransaction>): BankTransaction => ({
  ...monthTransactions('2026-11', 1).transactions[0],
  id: `00000000-0000-4000-8000-0000000009${id}`,
  ...values,
});

export function homeStandsOut(): ScopedStandsOut {
  return {
    ...NO_STANDS_OUT,
    items: [
      {
        kind: 'CATEGORY_ABOVE',
        category: 'SHOPPING',
        spending: '310.00',
        usual: '190.00',
        through: '2026-11-05',
        isNew: false,
      },
      {
        kind: 'PRICE_RISE',
        series: {...seriesLine(PHONE_KEY, 'Example Mobile', '15.00'), latestAmount: '40.00'},
        amount: '15.00',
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

export function rankingPage(
  merchants: MerchantRankingItem[],
  query: URLSearchParams,
): ScopedMerchantRanking {
  const {interval, period} = askedPeriod(query);
  return {
    baseCurrency: 'EUR',
    interval,
    start: period,
    end: period,
    through: period,
    comparedPeriods: NOT_COMPARED,
    spending: money(merchants.reduce((total, {spending}) => total + Number(spending), 0)),
    merchants: merchants.slice(0, Number(query.get('limit') ?? 50)),
    unspentMerchants: [],
    total: merchants.length,
    scope: homeScope(period, period),
  };
}

const homeRanking = (query: URLSearchParams) =>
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
      bankAccountDetails: null,
      bankAccountType: null,
      bankAccountId: HOME_ACCOUNT_ID,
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

function askedDays(query: URLSearchParams, history: HomeHistory) {
  const from = query.get('from') ?? query.get('scope[period]') ?? '';
  const to = query.get('to') ?? query.get('scope[to]');
  if (to !== null) return {from, to};
  const {interval, period} = askedPeriod(query);
  const {start, end} = paceFor(history, query.get('asOf')!, interval, period);
  return {from: start, to: end};
}

const paceFor = (history: HomeHistory, asOf: string, interval: string, period: string) =>
  interval === 'year' ? history.yearPaceOf(asOf, period) : history.paceOf(asOf, period || asOf);

async function mockHistoryEndpoints(page: Page, history: HomeHistory = homeHistory()) {
  await page.route('**/bank-transactions/balance-trend?**', (route) => {
    const query = params(route);
    const asOf = query.get('asOf')!;
    const {from, to} = askedDays(query, history);
    const lastDay = to && to < asOf ? to : asOf;
    return fulfillJson<ScopedBankBalanceTrend>(
      route,
      query.get('interval') === 'day'
        ? history.dayEnds(from, lastDay, asOf)
        : {
            ...history.trend,
            scope: {...history.trend.scope, from},
            periods: history.trend.periods.filter(
              ({start}) => !query.has('scope[period]') || (start >= from && start <= lastDay),
            ),
          },
    );
  });
  await page.route('**/bank-transactions/totals?**', (route) => {
    const query = params(route);
    return fulfillJson<BankTransactionTotals>(
      route,
      history.totalsBetween(query.get('filter[date][from]')!, query.get('filter[date][to]')!),
    );
  });
  await page.route('**/bank-transactions/cash-flow?**', (route) =>
    fulfillJson<ScopedBankTransactionCashFlow>(route, history.flow),
  );
  await page.route('**/bank-transactions/period-spending?**', (route) => {
    const {interval, period} = askedPeriod(params(route));
    return fulfillJson<ScopedPeriodSpending>(
      route,
      history.periodSpendingOf(interval, period, params(route).get('asOf')!),
    );
  });
  await page.route('**/bank-transactions/spending-pace?**', (route) => {
    const {interval, period} = askedPeriod(params(route));
    const asOf = params(route).get('asOf')!;
    return fulfillJson<ScopedSpendingPace>(route, paceFor(history, asOf, interval, period));
  });
  await page.route('**/bank-transactions/summary?**', (route) => {
    const {interval, period} = askedPeriod(params(route));
    const pace = paceFor(history, params(route).get('asOf')!, interval, period);
    const {spending, income, usual, start, end} = pace;
    const usualIncome = history.flow.periods.filter((one) => usual?.periods.includes(one.start));
    return fulfillJson<ScopedBankTransactionSummary>(route, {
      month: start.slice(0, 7),
      interval: pace.interval,
      start,
      end,
      through: pace.scope.through,
      daysInMonth: pace.daysInMonth,
      baseCurrency: pace.baseCurrency,
      totals: {
        spending,
        income,
        net: money(Number(income) - Number(spending)),
        ownTransfers: '0.00',
      },
      excluded: pace.excluded,
      daily: pace.daily,
      baseline: {
        months: usual?.months ?? [],
        periods: usual?.periods ?? [],
        daily: usual?.daily ?? [],
        spendingByThrough: usual?.byLastCoveredDay ?? null,
        spendingRangeByThrough: null,
        incomeByThrough:
          usual &&
          money(
            usualIncome.reduce((total, one) => total + Number(one.income), 0) / usualIncome.length,
          ),
      },
      categories: [],
      comparisons: pace.comparisons,
      scope: pace.scope,
    });
  });
  await page.route('**/bank-connections/coverage?**', (route) =>
    fulfillJson<DataCoverage>(route, history.coverageOf(params(route).get('asOf')!)),
  );
  await page.route('**/bank-transactions/breakdown?**', (route) => {
    const interval = params(route).get('interval') as 'year' | 'month';
    const by = params(route).get('by') as 'category' | 'source';
    const {period} = askedPeriod(params(route));
    const periods = history.breakdown[interval][by].filter(
      ({start}) => !period || start === period || start.slice(0, 7) === period.slice(0, 7),
    );
    return fulfillJson<ScopedBankTransactionBreakdown>(route, {
      baseCurrency: 'EUR',
      interval,
      by,
      periods,
      scope: homeScope(periods[0]?.start ?? period, periods[periods.length - 1]?.end ?? null),
    });
  });
}

async function mockHomeHistory(
  page: Page,
  history: HomeHistory = homeHistory(),
  {transactionsPerMonth = 15}: {transactionsPerMonth?: number} = {},
) {
  await mockHistoryEndpoints(page, history);
  await mockApi<ScopedStandsOut>(page, '**/bank-transactions/stands-out?**', NO_STANDS_OUT);
  const recurring = homeRecurring();
  await page.route('**/recurring-series?**', (route) =>
    fulfillJson<ScopedRecurringSeriesLists>(route, recurring),
  );
  await page.route('**/merchants/ranking?**', (route) =>
    fulfillJson<ScopedMerchantRanking>(route, homeRanking(params(route))),
  );
  await page.route('**/merchants?**', (route) =>
    fulfillJson<MerchantGroupsResponse>(route, {
      baseCurrency: 'EUR',
      merchants: [],
      total: 0,
    }),
  );
  await page.route('**/bank-transactions?**', (route) => {
    if (!['fetch', 'xhr'].includes(route.request().resourceType())) return route.continue();
    const from = params(route).get('filter[date][from]');
    const pagination = {
      index: Number(params(route).get('pagination[pageIndex]') ?? 0),
      size: Number(params(route).get('pagination[pageSize]') ?? transactionsPerMonth),
    };
    return fulfillJson<BankTransactionsResponse>(
      route,
      monthTransactions(
        from ? from.slice(0, 7) : HOME_MONTHS[HOME_MONTHS.length - 2],
        transactionsPerMonth,
        pagination,
      ),
    );
  });
}
