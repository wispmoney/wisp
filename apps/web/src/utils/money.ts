import {formatAmountInFile, formatCurrency, maskedBy} from './format-currency';
import {areAmountsHidden} from './hidden-amounts';

const formatters = new Map<string, Intl.NumberFormat>();

// Intl.NumberFormat: building a formatter costs far more than formatting with one.
function getFormatter(key: string, options: Intl.NumberFormatOptions) {
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat(undefined, options);
    formatters.set(key, formatter);
  }
  return formatter;
}

// IEEE 754: most decimal fractions have no exact binary float, so ×100 can land beside a whole cent.
export function toCents(value: string) {
  return Math.round(Number(value) * 100);
}

export const centsToDecimal = (cents: number) => (cents / 100).toFixed(2);

const shown = (formatter: Intl.NumberFormat, amount: number) =>
  areAmountsHidden() ? maskedBy(formatter) : formatter.format(amount);

const wholeFormatter = (currency: string | null) =>
  getFormatter(`whole:${currency ?? ''}`, {
    maximumFractionDigits: 0,
    ...(currency ? {style: 'currency', currency} : {}),
  });

const plainFormatter = () =>
  getFormatter('plain', {minimumFractionDigits: 2, maximumFractionDigits: 2});

export const formatWholeMoney = (value: string | number, currency: string | null) =>
  shown(wholeFormatter(currency), Number(value));

export function formatTypedAmount(value: number, currency: string | null) {
  if (Number.isInteger(value)) return wholeFormatter(currency).format(value);
  return currency ? formatAmountInFile(value, currency) : plainFormatter().format(value);
}

export const formatCompactMoney = (
  amount: number,
  currency: string | null,
  maximumFractionDigits = 1,
) =>
  shown(
    getFormatter(`compact:${currency ?? ''}:${maximumFractionDigits}`, {
      notation: 'compact',
      maximumFractionDigits,
      ...(currency ? {style: 'currency', currency} : {}),
    }),
    amount,
  ).replace(/K$/, 'k');

export function formatMoney(value: string | number, currency: string | null) {
  const amount = typeof value === 'number' ? value : Number(value);
  return currency ? formatCurrency(amount, currency) : shown(plainFormatter(), amount);
}

export const formatMoneyWithCode = (value: string | number, code: string) =>
  `${formatMoney(value, null)} ${code}`;

export const formatAxisMoney = (amount: number, currency: string) =>
  shown(
    getFormatter(`axis:${currency}`, {
      notation: 'compact',
      maximumFractionDigits: 1,
      style: 'currency',
      currency,
      currencyDisplay: 'narrowSymbol',
    }),
    amount,
  );

export const centsMoney = (cents: number, currency: string) =>
  formatCurrency(cents / 100, currency);
