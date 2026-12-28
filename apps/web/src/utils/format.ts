import {formatWholeMoney} from './money';

export function signOf(value: number) {
  if (value > 0) return '+';
  if (value < 0) return '−';
  return '';
}

export function wholeCents(cents: number | null, currency: string | null) {
  return cents === null ? '—' : formatWholeMoney(cents / 100, currency);
}
