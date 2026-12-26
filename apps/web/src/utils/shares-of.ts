const SMALLEST = 0.02;

export function sharesOf(sizes: number[], filled: number, smallest: number[] = []): number[] {
  const inBar = sizes.filter((size) => size > 0).length;
  const left = Math.max(filled, inBar * SMALLEST) - smallest.length * SMALLEST;
  const rest = sizes.reduce((sum, size, i) => (smallest.includes(i) ? sum : sum + size), 0);
  const shares = sizes.map((size, i) => {
    if (size === 0) return 0;
    return smallest.includes(i) ? SMALLEST : (size / rest) * left;
  });
  const tooSmall = shares.flatMap((one, i) => (one > 0 && one < SMALLEST - 1e-9 ? [i] : []));
  return tooSmall.length > 0 ? sharesOf(sizes, filled, [...smallest, ...tooSmall]) : shares;
}
