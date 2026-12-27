import type {BankBalanceTrend, BankBalanceTrendPeriod} from '@wisp/contracts';

import {knowsSameAccounts, withoutRate} from '@/features/banking/utils/known-accounts';
import type {ReadingDay} from '@/features/banking/utils/reading-days';
import {toCents} from '@/utils/money';

export type BalanceLineDay = ReadingDay & {isRunning: boolean; carriedOn: boolean};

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
  };
}

export function totalBalanceLine({periods}: BankBalanceTrend): BalanceLine {
  const all = periods.map((period) => ({
    day: {
      ...balanceDay(period, period.total === null ? null : toCents(period.total)),
      lacksRate: period.total === null && withoutRate(period.accounts).length > 0,
    },
    accounts: period.accounts,
  }));
  const known = all.filter(({day}) => day.known);
  const latest = known.pop();
  return {
    days: all.map(({day}) => day),
    comparedWith: known.find(({accounts}) => knowsSameAccounts(accounts, latest!.accounts))?.day,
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
  return {days, comparedWith: known.length > 1 ? known[0] : undefined};
}
