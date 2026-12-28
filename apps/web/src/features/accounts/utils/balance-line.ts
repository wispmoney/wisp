import type {BankBalanceTrend, BankBalanceTrendPeriod} from '@wisp/contracts';

import {knowsSameAccounts, unknownIn, withoutRate} from '@/features/banking/utils/known-accounts';
import type {ReadingDay} from '@/features/banking/utils/reading-days';
import {toCents} from '@/utils/money';

export type BalanceLineDay = ReadingDay & {
  isRunning: boolean;
  carriedOn: boolean;
  accountsWithoutRate: string[];
};

export type BalanceLine = {days: BalanceLineDay[]; comparedWith: BalanceLineDay | undefined};

function balanceDay(
  {start, end, complete}: BankBalanceTrendPeriod,
  cents: number | null,
): BalanceLineDay {
  return {
    from: start,
    date: end,
    known: cents !== null,
    through: cents,
    only: null,
    compared: null,
    lacksRate: false,
    isRunning: !complete,
    carriedOn: false,
    accountsWithoutRate: [],
  };
}

const comparedTo = (first: BalanceLineDay | undefined, day: BalanceLineDay): BalanceLineDay =>
  first && day.known && day.date > first.date ? {...day, compared: first.through} : day;

type OwnCurrency = {id: string; currency: string};

function inOneCurrency(periods: BankBalanceTrendPeriod[], shown: OwnCurrency[], currency: string) {
  const others = new Set(shown.flatMap((one) => (one.currency === currency ? [] : [one.id])));
  return periods.every(({accounts}) =>
    accounts.every(({id, ownBalance}) => !others.has(id) || Number(ownBalance ?? 0) === 0),
  );
}

const ownTotal = (accounts: BankBalanceTrendPeriod['accounts']) => {
  const known = accounts.flatMap(({ownBalance}) =>
    ownBalance === null ? [] : [toCents(ownBalance)],
  );
  return known.length === 0 ? null : known.reduce((sum, cents) => sum + cents, 0);
};

export function totalBalanceLine(
  {periods, baseCurrency}: BankBalanceTrend,
  shown: OwnCurrency[],
  restsIn?: string,
): BalanceLine & {currency: string | null} {
  const own =
    restsIn && restsIn !== baseCurrency && inOneCurrency(periods, shown, restsIn) ? restsIn : null;
  const all = periods.map((period) => {
    const accounts = period.accounts.filter(({id}) => shown.some((one) => one.id === id));
    const converted = period.total === null ? null : toCents(period.total);
    const cents = own ? ownTotal(accounts) : converted;
    const lacking = !own && cents === null ? withoutRate(accounts).map(({id}) => id) : [];
    return {
      day: {
        ...balanceDay(period, cents),
        lacksRate: lacking.length > 0,
        accountsWithoutRate: lacking,
        unknownAccounts: unknownIn(accounts),
      },
      accounts,
    };
  });
  const known = all.filter(({day}) => day.known);
  const latest = known.pop();
  const comparedWith = known.find(({accounts}) => knowsSameAccounts(accounts, latest!.accounts));
  return {
    days: all.map(({day, accounts}) =>
      comparedWith && knowsSameAccounts(accounts, comparedWith.accounts)
        ? comparedTo(comparedWith.day, day)
        : day,
    ),
    comparedWith: comparedWith?.day,
    currency: own ?? baseCurrency,
  };
}

export function accountBalanceLine(
  {periods}: BankBalanceTrend,
  accountId: string,
  coveredThrough?: string | null,
): BalanceLine {
  const all = periods.map((period) => {
    const own = period.accounts.find(({id}) => id === accountId)?.ownBalance ?? null;
    return {
      ...balanceDay(period, own === null ? null : toCents(own)),
      carriedOn: own !== null && coveredThrough != null && period.end > coveredThrough,
    };
  });
  const known = all.filter((day) => day.known);
  const days = known.length === 0 ? [] : all.slice(all.indexOf(known[0]));
  const comparedWith = known.length > 1 ? known[0] : undefined;
  return {days: days.map((day) => comparedTo(comparedWith, day)), comparedWith};
}
