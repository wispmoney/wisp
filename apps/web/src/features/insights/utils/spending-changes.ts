import type {PeriodSpending, PeriodSpendingCategory, SpendingComparison} from '@wisp/contracts';

import {categoryLabel} from '@/features/dashboard/utils/format';
import {toCents} from '@/features/dashboard/utils/money';

/** A change under this share of the compared period's whole spending is noise. */
const NOTABLE_OF_PERIOD = 0.005;
/** A category's change is worth its line from this share of what it is compared with. */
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

/** What a category's row says about its change: nothing without a comparison or for a small one. */
export function categoryChange(
  category: PeriodSpendingCategory,
  {comparisons}: PeriodSpending,
  comparison: SpendingComparison,
): SpendingChange | null {
  const compared = category[comparison];
  if (compared === null) return null;
  const cents = toCents(category.spending) - toCents(compared);
  if (category.isNew) return {cents, isNew: true};
  const notable =
    isNotableInPeriod(cents, comparisons[comparison]) &&
    Math.abs(cents) >= Math.abs(toCents(compared)) * NOTABLE_OF_ROW;
  return notable ? {cents, isNew: false} : null;
}

/** The category whose spending moved most, in either direction; null when none moved enough to say so. */
export function biggestChange(spending: PeriodSpending, comparison: SpendingComparison) {
  return spending.categories
    .flatMap((category) => {
      const change = categoryChange(category, spending, comparison);
      return change && isNotableInPeriod(change.cents, spending.comparisons[comparison])
        ? [{label: categoryLabel(category.category), cents: change.cents}]
        : [];
    })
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
