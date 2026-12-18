const SLICES = 7;
export const OTHER_SLICE = 'OTHER_SLICE';
export const NEUTRAL_SLICE_COLOR =
  'color-mix(in oklab, var(--color-chart-primary) 85%, transparent)';
export const OTHER_SLICE_COLOR = 'color-mix(in oklab, var(--color-chart-primary) 72%, transparent)';

export type SpendingSlice = {
  key: string;
  label: string;
  cents: number;
  color: string;
  share: number;
};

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

export const tagArcColor = (color: string) =>
  `color-mix(in oklab, ${color} 80%, var(--color-foreground))`;

export const sharedTotal = (cents: number[]) =>
  cents.reduce((sum, part) => sum + Math.max(0, part), 0);

export const isShare = (share: number) => share > 0 && share <= 1;

export function shareLabel(share: number) {
  const percent = Math.round(share * 100);
  return percent === 0 && share > 0 ? '<1%' : `${percent}%`;
}
