import {format, parseISO} from 'date-fns';

import {getFormatter} from '@/features/dashboard/utils/money';
import {formatCurrency} from '@/utils/format-currency';

export const dayLabel = (date: string) => format(parseISO(date), 'd MMM');

export const longDayLabel = (date: string) => format(parseISO(date), 'd MMMM');

export function rangeLabel(from: string, to: string) {
  const start = parseISO(from);
  const end = parseISO(to);
  if (from === to) return format(end, 'd MMM');
  if (format(start, 'yyyy-MM') === format(end, 'yyyy-MM'))
    return `${format(start, 'd')} – ${format(end, 'd MMM')}`;
  return `${format(start, 'd MMM')} – ${format(end, 'd MMM')}`;
}

export const centsMoney = (cents: number, currency: string) =>
  formatCurrency(cents / 100, currency);

export function axisMoney(cents: number, currency: string, wide: boolean) {
  return getFormatter(`axis:${currency}:${wide}`, {
    style: 'currency',
    currency,
    ...(wide ? {maximumFractionDigits: 0} : {notation: 'compact', maximumFractionDigits: 1}),
  })
    .format(cents / 100)
    .replace(/K$/, 'k');
}
