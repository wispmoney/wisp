const SMALLEST = 0.02;

export function sharesOf(sizes: number[], filled: number, raised: number[] = []): number[] {
  const inBar = sizes.filter((size) => size > 0).length;
  const left = Math.max(filled, inBar * SMALLEST) - raised.length * SMALLEST;
  const rest = sizes.reduce((sum, size, i) => (raised.includes(i) ? sum : sum + size), 0);
  const shares = sizes.map((size, i) => {
    if (size === 0) return 0;
    return raised.includes(i) ? SMALLEST : (size / rest) * left;
  });
  const tooSmall = shares.flatMap((one, i) => (one > 0 && one < SMALLEST - 1e-9 ? [i] : []));
  return tooSmall.length > 0 ? sharesOf(sizes, filled, [...raised, ...tooSmall]) : shares;
}
