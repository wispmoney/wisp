import {
  type BankTransactionCashFlowFilterValue,
  type ReportScope,
  SPENDING_COMPARISONS,
  type ScopedSpendingPace,
  type SpendingComparison,
} from '@wisp/contracts';

import {daysAfter} from '@/utils/day-labels';
import {toCents} from '@/utils/money';

import type {BankTransactionSearchParams} from '../types/bank-transaction';
import {periodDrill} from './drill-links';
import type {Comparison, ReadingDay, ReadingDays} from './reading-days';
import {joinedAccounts} from './scope-notes';

export type SpendingDay = ReadingDay & {day: number};

export type SpendingDays = ReadingDays<SpendingDay>;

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

export function newAccountsOf(pace: ScopedSpendingPace, against: SpendingComparison) {
  const {start, scope} = pace;
  const starts = comparedPace(pace, against)?.starts ?? [];
  const compareFrom = starts.reduce((first, day) => (day < first ? day : first), start);
  return joinedAccounts(scope).filter(({coveredFrom}) => coveredFrom >= compareFrom);
}

export const ROOM_CENTS = 999_999_999;

export const comparedCents = (paces: ScopedSpendingPace[]) =>
  paces.flatMap((pace) => [
    ...pace.daily.map(({cumulative}) => toCents(cumulative)),
    ...SPENDING_COMPARISONS.flatMap((value) => {
      const other = comparedPace(pace, value);
      return other ? [...other.daily, other.whole] : [];
    }),
  ]);

export const ninesOver = (cents: number[]) =>
  10 ** String(Math.max(ROOM_CENTS, ...cents.map(Math.abs))).length - 1;

const NOTABLE_OF_PERIOD = 0.005;

export const isNotableAgainst = (cents: number, wholePeriod: number) =>
  cents !== 0 && Math.abs(cents) >= Math.abs(wholePeriod) * NOTABLE_OF_PERIOD;

export const hasEndedWhole = (
  {spending, daily, daysInMonth, end}: ScopedSpendingPace,
  today: string,
) => spending !== null && daily.length === daysInMonth && end < today;

export function daysWithout(pace: ScopedSpendingPace, flows: BankTransactionCashFlowFilterValue[]) {
  const mayHideOnAnyDay = pace.excluded.missingBaseAmount > 0;
  const paid = new Set(
    [
      ...(flows.includes('SPENDING') ? pace.categories.flatMap(({days}) => days) : []),
      ...(flows.includes('INCOME') ? pace.incomeDays : []),
    ].map(({day}) => day),
  );
  return (day: number) => !mayHideOnAnyDay && !paid.has(day);
}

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
  const isComplete = hasEndedWhole(pace, today);
  const comparedAt = (day: number) =>
    isComplete && day === counted ? other?.whole : other?.daily[day - 1];
  const last = Math.min(pace.daysInMonth, Math.max(counted, ...pace.uncovered.map(({to}) => to)));
  const isEmpty = daysWithout(pace, ['SPENDING']);
  const carriesPartOfTotal = (day: number) => day === counted && unknown(day);
  const days = Array.from({length: last}, (_, index): SpendingDay => {
    const day = index + 1;
    const entry = day <= counted ? pace.daily[index] : undefined;
    const isPart = carriesPartOfTotal(day);
    const known = entry !== undefined && (isPart || !unknown(day));
    return {
      day,
      date: daysAfter(pace.start, day - 1),
      known,
      through: known ? toCents(entry.cumulative) : null,
      only: known && !isPart ? toCents(entry.spending) : null,
      hasNothing: known && !isPart && isEmpty(day),
      compared: known && !isPart && comparison === 'compared' ? (comparedAt(day) ?? null) : null,
    };
  });
  const comparedOnAxis = (day: number) =>
    day === pace.daysInMonth && day > counted ? other?.whole : other?.daily[day - 1];
  const axis =
    pace.end < today
      ? undefined
      : Array.from({length: pace.daysInMonth}, (_, index) => ({
          date: daysAfter(pace.start, index),
          compared: comparison === 'compared' ? (comparedOnAxis(index + 1) ?? null) : null,
        }));
  return {days, axis, counted: days[counted - 1] ?? null, comparison};
}

declare const chosenByPerson: unique symbol;

export type TransactionsSearch = Omit<Partial<BankTransactionSearchParams>, 'bankAccountIds'> & {
  bankAccountIds?: string[] & {[chosenByPerson]: true};
};

export const chosenAccounts = (
  answer: {scope: Pick<ReportScope, 'bankAccountIds'>} | undefined,
  chosen: string[] | undefined,
) =>
  (chosen ? {bankAccountIds: answer?.scope.bankAccountIds ?? chosen} : {}) as Pick<
    TransactionsSearch,
    'bankAccountIds'
  >;

export const balanceDrill = (
  {from, date}: ReadingDay,
  answer: Parameters<typeof chosenAccounts>[0],
  chosen: string[] | undefined,
): TransactionsSearch => ({
  ...periodDrill(from ?? date, date),
  ...chosenAccounts(answer, chosen),
});

export function flowLinks(
  flows: BankTransactionCashFlowFilterValue[],
  pace: ScopedSpendingPace,
  date: string,
  chosen: string[] | undefined,
) {
  const rule = (from: string): TransactionsSearch => ({
    ...periodDrill(from, date),
    cashFlows: flows,
    ...chosenAccounts(pace, chosen),
  });
  return {through: rule(pace.start), only: rule(date)};
}
