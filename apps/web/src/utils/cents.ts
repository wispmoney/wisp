// IEEE 754: most decimal fractions have no exact binary float, so ×100 can land beside a whole cent.
export function toCents(value: string | number) {
  return Math.round(Number(value) * 100);
}

export const centsToDecimal = (cents: number) => (cents / 100).toFixed(2);
