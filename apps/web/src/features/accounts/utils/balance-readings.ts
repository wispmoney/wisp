import type {BankBalanceTrendPeriod, ScopedBankBalanceTrend} from '@wisp/contracts';

import {type AccountEntry, accountBalance} from '@/features/banking/utils/account-groups';
import {
  balancesOf,
  knowsSameAccounts,
  unknownIn,
  withoutRate,
} from '@/features/banking/utils/known-accounts';
import {ownerMonthStart} from '@/features/banking/utils/owner-months';
import {type ReadingDay, coveredPoints, lastCovered} from '@/features/banking/utils/reading-days';
import {toCents} from '@/utils/money';
import {localDate} from '@/utils/month';

export type CountedAccount = {id: string; currency: string; amountNow: number | null};
export type BalanceNow = {cents: number; currency: string};

export type BalanceLineDay = ReadingDay & {
  isRunning: boolean;
  accountsWithoutRate: string[];
};

export type BalanceReading = {
  date?: string;
  cents: number | null;
  currency: string | null;
  change?: {cents: number; since: string};
  noDataAfter?: string;
};

type Point = {
  day: BalanceLineDay;
  accounts: BankBalanceTrendPeriod['accounts'];
  hasGap: boolean;
};

function inOneCurrency(
  periods: BankBalanceTrendPeriod[],
  counted: CountedAccount[],
  currency: string,
) {
  const others = new Set(counted.flatMap((one) => (one.currency === currency ? [] : [one.id])));
  return periods.every(({accounts}) =>
    accounts.every(({id, ownBalance}) => !others.has(id) || Number(ownBalance ?? 0) === 0),
  );
}

function lineCurrency(
  {periods, baseCurrency}: ScopedBankBalanceTrend,
  counted: CountedAccount[],
  now: BalanceNow | undefined,
) {
  const candidates = [now?.currency, ...counted.map(({currency}) => currency)];
  const own = candidates.find((currency) => currency && inOneCurrency(periods, counted, currency));
  return {currency: own ?? baseCurrency, isOwn: own !== undefined};
}

function historyStarts({periods, scope}: ScopedBankBalanceTrend) {
  const isEmpty = (id: string) =>
    scope.outOfDate.some((one) => one.bankAccountId === id && one.coveredThrough === null);
  const firstKnown = (id: string) =>
    periods.find(({accounts}) => accounts.some((one) => one.id === id && one.ownBalance !== null))
      ?.end;
  return (id: string) => {
    if (!scope.bankAccountIds.includes(id) || isEmpty(id)) return firstKnown(id);
    return scope.newAccounts.find((one) => one.bankAccountId === id)?.coveredFrom ?? '';
  };
}

function ownSum({total}: BankBalanceTrendPeriod, accounts: Point['accounts'], hasGap: boolean) {
  const known = accounts.flatMap(({ownBalance}) => ownBalance ?? []);
  const isPartial = total === null && hasGap;
  return known.length === 0 || isPartial
    ? null
    : known.reduce((sum, amount) => sum + toCents(amount), 0);
}

const countsAllOf = (counted: CountedAccount[], {accounts}: Point) =>
  unknownIn(accounts) === '' &&
  counted.every(
    ({id, amountNow}) =>
      !amountNow || accounts.some((one) => one.id === id && one.ownBalance !== null),
  );

// apps/web/docs/frontend-conventions.md, "Balance readings": figure, sentence, label, line and table read one result.
export function balanceReadings(
  trend: ScopedBankBalanceTrend | undefined,
  {
    counted,
    now,
    runningSince,
  }: {
    counted: CountedAccount[];
    now?: BalanceNow;
    runningSince?: string;
  },
) {
  const {currency, isOwn} = trend
    ? lineCurrency(trend, counted, now)
    : {currency: null, isOwn: false};
  const startOf = trend && historyStarts(trend);
  const coveredThrough = trend?.scope.heldBackBy[0]?.coveredThrough;
  const countedIds = counted.map(({id}) => id);
  const all = (trend?.periods ?? []).map((period): Point => {
    const accounts = balancesOf(period, countedIds);
    const hasGap = accounts.some(({id, ownBalance}) => {
      const start = startOf?.(id);
      return ownBalance === null && start !== undefined && start <= period.end;
    });
    const converted = period.total === null ? null : toCents(period.total);
    const cents = isOwn ? ownSum(period, accounts, hasGap) : converted;
    const lacking = !isOwn && cents === null ? withoutRate(accounts).map(({id}) => id) : [];
    return {
      accounts,
      hasGap,
      day: {
        from: period.start,
        date: period.end,
        known: cents !== null,
        through: cents,
        only: null,
        compared: null,
        lacksRate: lacking.length > 0,
        accountsWithoutRate: lacking,
        unknownAccounts: unknownIn(accounts),
        isRunning: runningSince !== undefined && period.end >= runningSince,
        carriedFrom:
          cents !== null && coveredThrough && period.end > coveredThrough
            ? coveredThrough
            : undefined,
      },
    };
  });
  const first = all.findIndex(({day, hasGap}) => day.known || day.lacksRate || hasGap);
  const points = first < 0 ? [] : all.slice(first);
  const known = points.filter(({day}) => day.known);
  const latest = known.pop();
  const start = known.find(
    ({day, accounts}) => !day.carriedFrom && knowsSameAccounts(accounts, latest!.accounts),
  );
  const isCompared = ({day, accounts}: Point) =>
    start !== undefined &&
    day.known &&
    day.date > start.day.date &&
    knowsSameAccounts(accounts, start.accounts);
  const days = points.map((point) =>
    isCompared(point) ? {...point.day, compared: start!.day.through} : point.day,
  );
  const covered = lastCovered(days);
  const change = (compared: number | null) =>
    compared === null || !start ? undefined : {cents: compared, since: start.day.date};

  const sinceLatest = latest ? points.slice(points.indexOf(latest) + 1).map(({day}) => day) : [];
  const newest = sinceLatest[sinceLatest.length - 1];
  const noRateAfter =
    latest && newest && sinceLatest.every(({lacksRate}) => lacksRate)
      ? {date: latest.day.date, accounts: newest.accountsWithoutRate}
      : undefined;

  const last = points[points.length - 1];
  const lastDay = days[days.length - 1];
  const isNowOnLine =
    now !== undefined && now.currency === currency && !!last && countsAllOf(counted, last);
  const atRest: BalanceReading = {
    cents: now?.cents ?? null,
    currency: now?.currency ?? currency,
    change: isNowOnLine && lastDay ? change(lastDay.compared) : undefined,
    noDataAfter: days[0]?.carriedFrom,
  };
  const changes = [
    {through: atRest.cents, compared: atRest.change?.cents ?? null},
    ...days,
  ].flatMap(({through, compared}) =>
    through === null || compared === null ? [] : [Math.abs(through - compared)],
  );
  return {
    currency,
    days,
    mostToSay: Math.max(Math.abs(now?.cents ?? 0), ...changes),
    covered,
    since: start?.day.date,
    noRateAfter,
    atRest,
    on: ({date, through, compared, carriedFrom}: BalanceLineDay): BalanceReading => ({
      date: carriedFrom ?? date,
      cents: carriedFrom && covered ? covered.through : through,
      currency,
      change: carriedFrom ? undefined : change(compared),
      noDataAfter: carriedFrom,
    }),
  };
}

export const countedAccounts = (shown: AccountEntry[]): CountedAccount[] =>
  shown.map(({account}) => ({
    id: account.id,
    currency: account.currency,
    amountNow: accountBalance(account)?.amount ?? null,
  }));

export const isKnownFromToday = (
  {connection}: AccountEntry,
  coveredFrom: string | null | undefined,
  today: string,
) => coveredFrom === today && localDate(new Date(connection.createdAt)) === today;

export type LineLength = 'line' | 'by-day' | 'one-day';

export function lineLength(
  byMonth: ScopedBankBalanceTrend,
  byDay: ScopedBankBalanceTrend,
  counted: CountedAccount[],
): LineLength {
  const months = coveredPoints(balanceReadings(byMonth, {counted}).days);
  if (months.length > 1) return 'line';
  const days = coveredPoints(balanceReadings(byDay, {counted}).days);
  if (days.length > 1) return 'by-day';
  const starts = byMonth.scope.newAccounts.map(({coveredFrom}) => coveredFrom);
  const isOlder = days.length === 0 && months.some(({date}) => starts.some((from) => from < date));
  return isOlder ? 'line' : 'one-day';
}

export function mayBeShort(
  trend: ScopedBankBalanceTrend,
  counted: CountedAccount[],
  startDay: number,
) {
  const {days} = balanceReadings(trend, {counted});
  if (days.some(({known}) => !known)) return false;
  const [first, ...later] = coveredPoints(days).map(({date}) => ownerMonthStart(date, startDay));
  return first !== undefined && later.every((month) => month === first);
}

export const hasLineOf = (trend: ScopedBankBalanceTrend, counted: CountedAccount[]) =>
  balanceReadings(trend, {counted}).days.some(({known}) => known);
