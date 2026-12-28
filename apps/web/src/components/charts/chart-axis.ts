import {getFormatter} from '@/utils/money';

const STEPS = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];

export function axisTicks(minCents: number, maxCents: number) {
  const low = Math.min(minCents, 0) / 100;
  const high = maxCents > 0 || minCents >= 0 ? Math.max(maxCents / 100, 10) : 0;
  const magnitude = 10 ** Math.floor(Math.log10((high - low) / 6));
  let best: {first: number; last: number; step: number} | null = null;
  for (const scale of [magnitude, magnitude * 10])
    for (const s of STEPS) {
      const step = s * scale;
      const first = Math.floor((low * 1.02) / step);
      const last = Math.ceil((high * 1.02) / step);
      const count = last - first;
      if (count < 4 || count > 6) continue;
      const reach = count * step;
      const bestReach = best ? (best.last - best.first) * best.step : Infinity;
      if (reach <= bestReach + 1e-9) best = {first, last, step};
    }
  const {first, last, step} = best!;
  return Array.from({length: last - first + 1}, (_, index) => (first + index) * step);
}

export function axisFormatter(currency: string | null) {
  return getFormatter(`axis:${currency ?? ''}`, {
    notation: 'compact',
    maximumFractionDigits: 1,
    ...(currency ? {style: 'currency', currency, currencyDisplay: 'narrowSymbol'} : {}),
  });
}

const LABEL_GAP = 8;

export function spacedTicks(
  indexes: number[],
  xOf: (index: number) => number,
  labelWidth: number,
  chartWidth: number,
) {
  const room = labelWidth + LABEL_GAP;
  const everyNth = (every: number) =>
    indexes.filter((_, at) => (indexes.length - 1 - at) % every === 0);
  let every = 1;
  while (
    every < indexes.length &&
    everyNth(every).some((index, at, kept) => at > 0 && xOf(index) - xOf(kept[at - 1]) < room)
  )
    every++;
  const placed = everyNth(every).map((index) => {
    const x = xOf(index);
    let anchor: 'start' | 'middle' | 'end' = 'middle';
    if (x - labelWidth / 2 < 0) anchor = 'start';
    if (x + labelWidth / 2 > chartWidth) anchor = 'end';
    const left = {start: x, middle: x - labelWidth / 2, end: x - labelWidth}[anchor];
    return {index, anchor, left};
  });
  const [first] = placed;
  const kept = placed.slice(-1);
  for (const label of placed.slice(1, -1).reverse())
    if (label.left + room <= kept[0].left && label.left >= first.left + room) kept.unshift(label);
  if (placed.length > 1 && first.left + room <= kept[0].left) kept.unshift(first);
  return kept;
}
