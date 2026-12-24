export function dateShift(index: number, count: number) {
  if (index === count - 1) return 1;
  return index === 0 ? 0 : 0.5;
}

const spread = (last: number, gaps: number) =>
  Array.from({length: gaps + 1}, (_, i) => Math.round((i * last) / gaps));

export function datesToTry(count: number, most: number) {
  const last = count - 1;
  const tries = Array.from({length: Math.min(most, last)}, (_, i) => spread(last, i + 1));
  return [...new Set([last, ...tries.flat()])].sort((a, b) => a - b);
}

export function chartDates(
  {plot, labels, gap}: {plot: number; labels: readonly number[]; gap: number},
  most: number,
) {
  const count = labels.length;
  const last = count - 1;
  const start = (index: number) =>
    (last === 0 ? plot : (plot * index) / last) - dateShift(index, count) * labels[index];
  const clear = (shown: number[]) =>
    shown.every(
      (index, i) => i === 0 || start(index) - start(shown[i - 1]) - labels[shown[i - 1]] >= gap,
    );
  for (let gaps = Math.min(most, last); gaps > 0; gaps -= 1) {
    const shown = spread(last, gaps);
    if (clear(shown)) return shown;
  }
  return [last];
}
