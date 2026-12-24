export function dateShift(index: number, count: number) {
  if (index === count - 1) return 1;
  return index === 0 ? 0 : 0.5;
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
    const shown = Array.from({length: gaps + 1}, (_, i) => Math.round((i * last) / gaps));
    if (clear(shown)) return shown;
  }
  return [last];
}
