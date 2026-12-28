const formatters = new Map<number, Intl.NumberFormat>();

const whole = new Intl.NumberFormat(undefined, {maximumFractionDigits: 0});

export const formatCount = (count: number) => whole.format(count);

export function formatCompactCount(count: number, maximumFractionDigits = 1) {
  let formatter = formatters.get(maximumFractionDigits);
  if (!formatter) {
    formatter = new Intl.NumberFormat(undefined, {notation: 'compact', maximumFractionDigits});
    formatters.set(maximumFractionDigits, formatter);
  }
  return formatter.format(count).replace(/K$/, 'k');
}
