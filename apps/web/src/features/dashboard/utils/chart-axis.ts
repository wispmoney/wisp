import {getFormatter} from './money';

const STEPS = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];

/**
 * Round steps from zero that cover every value, so gridlines read as a ruler. Takes cents. Of the rulers with four to
 * six steps, the one reaching least past the values, so the line fills the plot whatever its amounts.
 */
export function axisTicks(minCents: number, maxCents: number) {
  const low = Math.min(minCents, 0) / 100;
  // An all-negative line tops out at zero instead of four empty positive steps.
  const high = maxCents > 0 || minCents >= 0 ? Math.max(maxCents / 100, 10) : 0;
  const magnitude = 10 ** Math.floor(Math.log10((high - low) / 6));
  let best: {first: number; last: number; step: number} | null = null;
  for (const scale of [magnitude, magnitude * 10])
    for (const s of STEPS) {
      const step = s * scale;
      // Headroom, so the tallest bar or deepest dip never touches the frame.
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
