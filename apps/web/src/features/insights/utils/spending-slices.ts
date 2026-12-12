const SLICES = 7;
export const OTHER_SLICE = 'OTHER_SLICE';
/** A part with no colour of its own. */
export const NEUTRAL_SLICE_COLOR =
  'color-mix(in oklab, var(--color-chart-primary) 85%, transparent)';
/** What stands for several parts: the quietest grey that still shows on the page. */
export const OTHER_SLICE_COLOR = 'color-mix(in oklab, var(--color-chart-primary) 70%, transparent)';

export type SpendingSlice = {
  key: string;
  label: string;
  cents: number;
  color: string;
  share: number;
};

/**
 * The biggest parts, a slice each, and one slice for the rest of the whole, which says how many it holds. `parts` is
 * biggest first and can stop short of the whole, but not of the slices.
 */
export function spendingSlices(
  parts: Omit<SpendingSlice, 'share'>[],
  whole: {cents: number; count: number},
  noun: {one: string; many: string},
): SpendingSlice[] {
  const slices = parts.slice(0, SLICES);
  const others = whole.count - slices.length;
  if (others > 0)
    slices.push({
      key: OTHER_SLICE,
      label: `${others.toLocaleString()} other ${others === 1 ? noun.one : noun.many}`,
      cents: whole.cents - slices.reduce((sum, {cents}) => sum + cents, 0),
      color: OTHER_SLICE_COLOR,
    });
  return slices.map((slice) => ({...slice, share: slice.cents / whole.cents}));
}

/** A tag's colour as a ring's arc: some are too light to stand out from the page on their own. */
export const tagArcColor = (color: string) =>
  `color-mix(in oklab, ${color} 80%, var(--color-foreground))`;

/** What every share is of: refunds can take a part below zero, so it is the total of the rest. */
export const sharedTotal = (cents: number[]) =>
  cents.reduce((sum, part) => sum + Math.max(0, part), 0);

/** Refunds can take a tag below zero, or the rest of the period below the tag: neither is a part of it. */
export const isShare = (share: number) => share > 0 && share <= 1;

/** A share as a whole percent, with "<1%" in place of a zero that is not one. */
export function shareLabel(share: number) {
  const percent = Math.round(share * 100);
  return percent === 0 && share > 0 ? '<1%' : `${percent}%`;
}
