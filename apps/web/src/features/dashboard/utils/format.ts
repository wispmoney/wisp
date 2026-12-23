import {formatWholeMoney} from './money';

export function signOf(value: number) {
  if (value > 0) return '+';
  if (value < 0) return '−';
  return '';
}

export function signed(cents: number, currency: string | null) {
  const sign = signOf(cents);
  return `${sign}${formatWholeMoney(Math.abs(cents) / 100, currency)}`;
}

export function wholeCents(cents: number | null, currency: string | null) {
  return cents === null ? '—' : formatWholeMoney(cents / 100, currency);
}
