const currencyFormatters = new Map<string, Intl.NumberFormat>();

export function getCurrencyFormatter(currency: string) {
  let formatter = currencyFormatters.get(currency);
  if (!formatter) {
    formatter = new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      currencyDisplay: 'symbol',
    });
    currencyFormatters.set(currency, formatter);
  }
  return formatter;
}

export const currencySign = (currency: string) =>
  getCurrencyFormatter(currency)
    .formatToParts(0)
    .find(({type}) => type === 'currency')!.value;

export function amountRoundsToZero(amount: number, currency: string) {
  const digits = getCurrencyFormatter(currency).resolvedOptions().maximumFractionDigits ?? 2;
  return Number(amount.toFixed(digits)) === 0;
}

export function formatCurrency(amount: number, currency: string) {
  return getCurrencyFormatter(currency).format(amount);
}

export function signedAmount(amount: number, currency: string) {
  const zero = amountRoundsToZero(amount, currency);
  const text = getCurrencyFormatter(currency).format(zero ? 0 : amount);
  return !zero && amount > 0 ? `+${text}` : text;
}
