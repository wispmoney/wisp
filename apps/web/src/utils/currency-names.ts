import {formatCount} from '@/utils/count';

const names = new Intl.DisplayNames(['en'], {type: 'currency', fallback: 'code'});

export function currencyName(code: string) {
  try {
    return names.of(code) ?? code;
  } catch {
    return code;
  }
}

export function currencyLabel(code: string) {
  const name = currencyName(code);
  return name === code ? code : `${code} · ${name}`;
}

export function missingAmountsLabel(count: number, currency: string) {
  return count === 1
    ? `1 transaction isn't in ${currency} totals`
    : `${formatCount(count)} transactions aren't in ${currency} totals`;
}
