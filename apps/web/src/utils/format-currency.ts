import {HIDDEN_DIGITS, areAmountsHidden, unlessHidden} from './hidden-amounts';

const currencyFormatters = new Map<string, Intl.NumberFormat>();

function getCurrencyFormatter(currency: string) {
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

const DIGITS: ReadonlySet<string> = new Set(['group', 'decimal', 'fraction', 'compact']);

const joined = (parts: Intl.NumberFormatPart[]) => parts.map(({value}) => value).join('');

export const maskedBy = (formatter: Intl.NumberFormat, sign = 0) =>
  joined(
    formatter
      .formatToParts(sign)
      .filter(({type}) => !DIGITS.has(type))
      .map((part) => (part.type === 'integer' ? {...part, value: HIDDEN_DIGITS} : part)),
  );

export const currencySign = (currency: string) =>
  getCurrencyFormatter(currency)
    .formatToParts(0)
    .find(({type}) => type === 'currency')!.value;

export function amountRoundsToZero(amount: number, currency: string) {
  const digits = getCurrencyFormatter(currency).resolvedOptions().maximumFractionDigits ?? 2;
  return Number(amount.toFixed(digits)) === 0;
}

export function amountParts(amount: number, currency: string) {
  const formatter = getCurrencyFormatter(currency);
  if (areAmountsHidden()) return {whole: maskedBy(formatter), cents: '', after: ''};
  const parts = formatter.formatToParts(amount);
  const decimal = parts.findIndex(({type}) => type === 'decimal');
  if (decimal < 0) return {whole: joined(parts), cents: '', after: ''};
  const centsEnd = parts.findIndex(({type}) => type === 'fraction') + 1;
  return {
    whole: joined(parts.slice(0, decimal)),
    cents: joined(parts.slice(decimal, centsEnd)),
    after: joined(parts.slice(centsEnd)),
  };
}

export const formatAmountInFile = (amount: number, currency: string) =>
  getCurrencyFormatter(currency).format(amount);

const withPlus = (text: string) => `+${text}`;

export function signedAmountInFile(amount: number, currency: string) {
  // Intl.NumberFormat: formats a negative amount that rounds to zero with its sign, as "-€0.00".
  const zero = amountRoundsToZero(amount, currency);
  const text = formatAmountInFile(zero ? 0 : amount, currency);
  return !zero && amount > 0 ? withPlus(text) : text;
}

export const formatCurrency = (amount: number, currency: string) =>
  areAmountsHidden()
    ? maskedBy(getCurrencyFormatter(currency))
    : formatAmountInFile(amount, currency);

export function signedAmount(amount: number, currency: string) {
  if (!areAmountsHidden()) return signedAmountInFile(amount, currency);
  const sign = amountRoundsToZero(amount, currency) ? 0 : Math.sign(amount);
  const text = maskedBy(getCurrencyFormatter(currency), sign);
  return sign > 0 ? withPlus(text) : text;
}

export const netAmount = (net: number, currency: string) =>
  areAmountsHidden() ? formatCurrency(net, currency) : signedAmountInFile(net, currency);

export const withSign = (sign: string, amount: string) => unlessHidden(sign + amount, amount);
