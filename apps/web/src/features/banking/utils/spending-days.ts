import type {ScopedSpendingPace} from '@wisp/contracts';

import {daysAfter} from '@/utils/day-labels';
import {toCents} from '@/utils/money';

import type {BankTransactionSearchParams} from '../types/bank-transaction';
import {flowDrill} from './drill-links';

export type SpendingDay = {
  day: number;
  date: string;
  known: boolean;
  through: number | null;
  only: number | null;
  usual: number | null;
};

export type Comparison = 'usual' | 'missing-days' | 'too-little-history' | 'unknown';

export type SpendingDays = {
  days: SpendingDay[];
  counted: SpendingDay | null;
  comparison: Comparison;
};

function comparisonOf(pace: ScopedSpendingPace): Comparison {
  if (pace.spending === null) return 'unknown';
  if (pace.scope.missingDays.length > 0) return 'missing-days';
  if (!pace.usual) return 'too-little-history';
  return 'usual';
}

export function spendingDays(pace: ScopedSpendingPace): SpendingDays {
  const comparison = comparisonOf(pace);
  const unknown = (day: number) => pace.uncovered.some(({from, to}) => from <= day && day <= to);
  const counted = pace.spending === null ? 0 : pace.daily.length;
  const last = Math.min(pace.daysInMonth, Math.max(counted, ...pace.uncovered.map(({to}) => to)));
  const days = Array.from({length: last}, (_, index): SpendingDay => {
    const day = index + 1;
    const entry = day <= counted ? pace.daily[index] : undefined;
    const known = entry !== undefined && !unknown(day);
    const usual = pace.usual?.daily[index];
    return {
      day,
      date: daysAfter(pace.start, day - 1),
      known,
      through: known ? toCents(entry.cumulative) : null,
      only: known ? toCents(entry.spending) : null,
      usual: known && comparison === 'usual' && usual ? toCents(usual.average) : null,
    };
  });
  return {days, counted: counted > 0 ? days[counted - 1] : null, comparison};
}

export type TransactionsSearch = Partial<BankTransactionSearchParams>;

export const chosenAccounts = (
  pace: ScopedSpendingPace,
  chosen: string[] | undefined,
): TransactionsSearch => (chosen ? {bankAccountIds: pace.scope.bankAccountIds} : {});

export function spendingLinks(
  pace: ScopedSpendingPace,
  date: string,
  chosen: string[] | undefined,
) {
  const rule = (from: string): TransactionsSearch => ({
    ...flowDrill('SPENDING', from, date),
    ...chosenAccounts(pace, chosen),
  });
  return {through: rule(pace.start), only: rule(date)};
}
