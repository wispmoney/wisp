import {formatWholeMoney} from './money';

export function wholeCents(cents: number | null, currency: string | null) {
  return cents === null ? '—' : formatWholeMoney(cents / 100, currency);
}
