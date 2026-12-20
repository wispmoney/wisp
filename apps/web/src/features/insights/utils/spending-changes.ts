import type {ComparedSpending, ScopedPeriodSpending, SpendingComparison} from '@wisp/contracts';

import {toCents} from '@/features/dashboard/utils/money';

const NOTABLE_OF_PERIOD = 0.005;
const NOTABLE_OF_ROW = 0.2;

export type SpendingChange = {cents: number; isNew: boolean};

export function totalChange(
  spending: Pick<ScopedPeriodSpending, 'total' | 'comparisons'>,
  comparison: SpendingComparison,
) {
  const {total} = spending;
  const compared = total[comparison];
  if (total.spending === null || compared === null) return null;
  return notableChange(toCents(total.spending) - toCents(compared), spending, comparison);
}

export const notableChange = (
  cents: number,
  spending: Pick<ScopedPeriodSpending, 'comparisons'>,
  comparison: SpendingComparison,
) => (isNotableInPeriod(cents, spending, comparison) ? cents : 0);

export function rowChange(
  row: ComparedSpending & {isNew: boolean},
  spending: Pick<ScopedPeriodSpending, 'total' | 'firstDate' | 'start' | 'comparisons'>,
  comparison: SpendingComparison,
): SpendingChange | null {
  const compared = row[comparison];
  if (compared === null && spending.total[comparison] !== null) return null;
  const cents = toCents(row.spending) - toCents(compared ?? '0');
  if (row.isNew) {
    const {firstDate, start, comparisons} = spending;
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

export function biggestChange(
  rows: {label: string; change: SpendingChange | null}[],
  spending: Pick<ScopedPeriodSpending, 'total' | 'comparisons'>,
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

function isNotableInPeriod(
  cents: number,
  {comparisons}: Pick<ScopedPeriodSpending, 'comparisons'>,
  comparison: SpendingComparison,
) {
  const {wholePeriod} = comparisons.usual ?? comparisons[comparison] ?? {wholePeriod: '0'};
  return isNotableAgainst(cents, toCents(wholePeriod));
}

export const isNotableAgainst = (cents: number, usualPeriod: number) =>
  cents !== 0 && Math.abs(cents) >= Math.abs(usualPeriod) * NOTABLE_OF_PERIOD;
