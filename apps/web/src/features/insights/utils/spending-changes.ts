import type {ComparedSpending, PeriodSpending, SpendingComparison} from '@wisp/contracts';

import {toCents} from '@/features/dashboard/utils/money';

/** A change under this share of a usual period's whole spending is noise. */
const NOTABLE_OF_PERIOD = 0.005;
/** A row's change is worth its line from this share of the row's own usual. */
const NOTABLE_OF_ROW = 0.2;

export type SpendingChange = {cents: number; isNew: boolean};

/** The period's total against the comparison, in cents; 0 for a change too small to tell apart, null without one. */
export function totalChange(spending: PeriodSpending, comparison: SpendingComparison) {
  const {total} = spending;
  const compared = total[comparison];
  if (compared === null) return null;
  return notableChange(toCents(total.spending) - toCents(compared), spending, comparison);
}

/** A period's change in cents, 0 when too small against what is usually spent to tell apart. */
export const notableChange = (
  cents: number,
  spending: PeriodSpending,
  comparison: SpendingComparison,
) => (isNotableInPeriod(cents, spending, comparison) ? cents : 0);

/**
 * What a category's, merchant's or tag's row says about its change. It is new when the owner's earlier data holds none
 * of it; a change is worth saying only against the row's own usual, so there is none before a usual exists.
 */
export function rowChange(
  row: ComparedSpending & {isNew: boolean},
  spending: PeriodSpending,
  comparison: SpendingComparison,
): SpendingChange | null {
  const compared = row[comparison];
  // Uncategorized spending and refunds are compared with nothing, so they are not new either.
  if (compared === null && spending.total[comparison] !== null) return null;
  const cents = toCents(row.spending) - toCents(compared ?? '0');
  if (row.isNew) {
    const {firstDate, start, comparisons} = spending;
    // Earlier periods can be covered without holding a transaction.
    const hasEarlierData =
      (firstDate !== null && firstDate < start) ||
      comparisons.usual !== null ||
      comparisons.previous !== null;
    return hasEarlierData ? {cents, isNew: true} : null;
  }
  if (compared === null || row.usual === null) return null;
  const notable =
    isNotableInPeriod(cents, spending, comparison) &&
    Math.abs(cents) >= Math.abs(toCents(row.usual)) * NOTABLE_OF_ROW;
  return notable ? {cents, isNew: false} : null;
}

/** The row whose spending moved most, in either direction; null when none moved enough to say so. */
export function biggestChange(
  rows: {label: string; change: SpendingChange | null}[],
  spending: PeriodSpending,
  comparison: SpendingComparison,
) {
  if (spending.total[comparison] === null) return null;
  return rows
    .flatMap(({label, change}) =>
      change && isNotableInPeriod(change.cents, spending, comparison)
        ? [{label, cents: change.cents}]
        : [],
    )
    .reduce<{label: string; cents: number} | null>(
      (biggest, change) =>
        biggest && Math.abs(biggest.cents) >= Math.abs(change.cents) ? biggest : change,
      null,
    );
}

/** Measured against the usual period, or against the compared one while there is no usual yet. */
function isNotableInPeriod(
  cents: number,
  {comparisons}: PeriodSpending,
  comparison: SpendingComparison,
) {
  const {wholePeriod} = comparisons.usual ?? comparisons[comparison] ?? {wholePeriod: '0'};
  return isNotableAgainst(cents, toCents(wholePeriod));
}

/** Whether a difference in cents is worth saying beside what a usual period's spending comes to. */
export const isNotableAgainst = (cents: number, usualPeriod: number) =>
  cents !== 0 && Math.abs(cents) >= Math.abs(usualPeriod) * NOTABLE_OF_PERIOD;
