import type {ComparedSpending, PeriodSpending, SpendingComparison} from '@wisp/contracts';

import {toCents} from '@/features/dashboard/utils/money';

/** A change under this share of the compared period's whole spending is noise. */
const NOTABLE_OF_PERIOD = 0.005;
/** A row's change is worth its line from this share of what it is compared with. */
const NOTABLE_OF_ROW = 0.2;

export type SpendingChange = {cents: number; isNew: boolean};

/** The period's total against the comparison, in cents; 0 for a change too small to tell apart, null without one. */
export function totalChange({total, comparisons}: PeriodSpending, comparison: SpendingComparison) {
  const compared = total[comparison];
  if (compared === null) return null;
  return notableChange(toCents(total.spending) - toCents(compared), comparisons[comparison]);
}

/** A period's change in cents, 0 when too small against what was usually spent to tell apart. */
export const notableChange = (cents: number, compared: {wholePeriod: string} | null) =>
  isNotableInPeriod(cents, compared) ? cents : 0;

/** What a category's, merchant's or tag's row says about its change: nothing without a comparison or for a small one. */
export function rowChange(
  row: ComparedSpending & {isNew: boolean},
  {comparisons}: PeriodSpending,
  comparison: SpendingComparison,
): SpendingChange | null {
  const compared = row[comparison];
  if (compared === null) return null;
  const cents = toCents(row.spending) - toCents(compared);
  if (row.isNew) return {cents, isNew: true};
  const notable =
    isNotableInPeriod(cents, comparisons[comparison]) &&
    Math.abs(cents) >= Math.abs(toCents(compared)) * NOTABLE_OF_ROW;
  return notable ? {cents, isNew: false} : null;
}

/** The row whose spending moved most, in either direction; null when none moved enough to say so. */
export function biggestChange(
  rows: {label: string; change: SpendingChange | null}[],
  {comparisons}: PeriodSpending,
  comparison: SpendingComparison,
) {
  return rows
    .flatMap(({label, change}) =>
      change && isNotableInPeriod(change.cents, comparisons[comparison])
        ? [{label, cents: change.cents}]
        : [],
    )
    .reduce<{label: string; cents: number} | null>(
      (biggest, change) =>
        biggest && Math.abs(biggest.cents) >= Math.abs(change.cents) ? biggest : change,
      null,
    );
}

function isNotableInPeriod(cents: number, compared: {wholePeriod: string} | null) {
  return (
    cents !== 0 &&
    Math.abs(cents) >= Math.abs(toCents(compared?.wholePeriod ?? '0')) * NOTABLE_OF_PERIOD
  );
}
