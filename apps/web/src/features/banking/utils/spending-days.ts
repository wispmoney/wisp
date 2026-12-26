import {
  type ReportScope,
  SPENDING_COMPARISONS,
  type ScopedSpendingPace,
  type SpendingComparison,
} from '@wisp/contracts';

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
  compared: number | null;
};

export type Comparison = 'compared' | 'missing-days' | 'too-little-history' | 'unknown';

export type SpendingDays = {
  days: SpendingDay[];
  counted: SpendingDay | null;
  comparison: Comparison;
};

export function comparedPace(pace: ScopedSpendingPace, against: SpendingComparison) {
  if (against === 'usual') {
    const {usual} = pace;
    return (
      usual && {
        starts: usual.periods,
        daily: usual.daily.map(({average}) => toCents(average)),
        whole: toCents(usual.month),
      }
    );
  }
  const earlier = pace.comparisons[against];
  return (
    earlier && {
      starts: [earlier.start],
      daily: earlier.daily.map(({cumulative}) => toCents(cumulative)),
      whole: toCents(earlier.total),
    }
  );
}

const SMALLEST_ROOM_CENTS = 999_999_999;

export const comparedCents = (paces: ScopedSpendingPace[]) =>
  paces.flatMap((pace) => [
    ...pace.daily.map(({cumulative}) => toCents(cumulative)),
    ...SPENDING_COMPARISONS.flatMap((value) => {
      const other = comparedPace(pace, value);
      return other ? [...other.daily, other.whole] : [];
    }),
  ]);

export const ninesOver = (cents: number[]) =>
  10 ** String(Math.max(SMALLEST_ROOM_CENTS, ...cents.map(Math.abs))).length - 1;

const NOTABLE_OF_PERIOD = 0.005;

export const isNotableAgainst = (cents: number, wholePeriod: number) =>
  cents !== 0 && Math.abs(cents) >= Math.abs(wholePeriod) * NOTABLE_OF_PERIOD;

export function spendingDays(
  pace: ScopedSpendingPace,
  {against, today}: {against: SpendingComparison; today: string},
): SpendingDays {
  const other = comparedPace(pace, against);
  const comparisonOf = (): Comparison => {
    if (pace.spending === null) return 'unknown';
    if (pace.scope.missingDays.length > 0) return 'missing-days';
    return other ? 'compared' : 'too-little-history';
  };
  const comparison = comparisonOf();
  const unknown = (day: number) => pace.uncovered.some(({from, to}) => from <= day && day <= to);
  const counted = pace.spending === null ? 0 : pace.daily.length;
  const isComplete = counted === pace.daysInMonth && pace.end < today;
  const comparedAt = (day: number) =>
    isComplete && day === counted ? other?.whole : other?.daily[day - 1];
  const last = Math.min(pace.daysInMonth, Math.max(counted, ...pace.uncovered.map(({to}) => to)));
  const days = Array.from({length: last}, (_, index): SpendingDay => {
    const day = index + 1;
    const entry = day <= counted ? pace.daily[index] : undefined;
    const known = entry !== undefined && !unknown(day);
    return {
      day,
      date: daysAfter(pace.start, day - 1),
      known,
      through: known ? toCents(entry.cumulative) : null,
      only: known ? toCents(entry.spending) : null,
      compared: known && comparison === 'compared' ? (comparedAt(day) ?? null) : null,
    };
  });
  return {days, counted: counted > 0 ? days[counted - 1] : null, comparison};
}

export type TransactionsSearch = Partial<BankTransactionSearchParams>;

export const chosenAccounts = (
  {scope}: {scope: Pick<ReportScope, 'bankAccountIds'>},
  chosen: string[] | undefined,
): TransactionsSearch => (chosen ? {bankAccountIds: scope.bankAccountIds} : {});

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
