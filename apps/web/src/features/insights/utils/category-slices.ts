import type {PeriodSpendingCategory} from '@wisp/contracts';

import {categoryLabel} from '@/features/dashboard/utils/format';
import {toCents} from '@/features/dashboard/utils/money';

const SLICES = 7;
export const OTHER_SLICE = 'OTHER_CATEGORIES';

export type CategorySlice = {key: string; label: string; cents: number; share: number};

/** Spent across categories, without the ones refunds took below zero; every share is of this. */
export const sharedSpending = (categories: PeriodSpendingCategory[]) =>
  categories.reduce((sum, {spending}) => sum + Math.max(0, toCents(spending)), 0);

/** The biggest categories, a slice each, and one slice for the rest, which says how many it holds. */
export function categorySlices(categories: PeriodSpendingCategory[]): CategorySlice[] {
  const total = sharedSpending(categories);
  const spent = categories.filter(({spending}) => toCents(spending) > 0);
  const rest = spent.slice(SLICES);
  const slices: Omit<CategorySlice, 'share'>[] = spent
    .slice(0, SLICES)
    .map(({category, spending}) => ({
      key: category,
      label: categoryLabel(category),
      cents: toCents(spending),
    }));
  if (rest.length > 0)
    slices.push({
      key: OTHER_SLICE,
      label: `${rest.length} other ${rest.length === 1 ? 'category' : 'categories'}`,
      cents: sharedSpending(rest),
    });
  return slices.map((slice) => ({...slice, share: slice.cents / total}));
}

/** A share as a whole percent, with "<1%" in place of a zero that is not one. */
export function shareLabel(share: number) {
  const percent = Math.round(share * 100);
  return percent === 0 && share > 0 ? '<1%' : `${percent}%`;
}
