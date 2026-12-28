import type {BankTransaction, RecurringSeries} from '@wisp/contracts';
import {differenceInCalendarMonths, format} from 'date-fns';

import {categoryColour} from '@/features/banking/utils/bank-transaction-category-meta';
import {formatBankTransactionCompactDate} from '@/features/banking/utils/formatters';
import {chartMonth} from '@/features/banking/utils/recurring-format';
import {unlessHidden} from '@/utils/hidden-amounts';
import {centsMoney, formatWholeMoney, toCents} from '@/utils/money';
import {parseCalendarDate} from '@/utils/month';

const MOST_POINTS = 12;

export type PaymentPoint = {id: string; date: string; tick: string; cents: number};

const firstOf = (month: string) => parseCalendarDate(`${month}-01`);

export function paymentPoints(
  series: RecurringSeries,
  transactions: readonly BankTransaction[],
): PaymentPoint[] {
  const paid = transactions
    .slice(0, MOST_POINTS)
    .flatMap(({id, bookingDate, date: made, amount}) => {
      const date = bookingDate ?? made;
      if (!date) return [];
      return [{id, date, month: chartMonth(date, series), cents: Math.abs(toCents(amount))}];
    })
    .sort((a, b) => a.date.localeCompare(b.date));
  const [first, last] = [paid[0], paid[paid.length - 1]];
  if (!first || !last) return [];
  const months = differenceInCalendarMonths(firstOf(last.month), firstOf(first.month));
  return paid.map(({month, ...point}) => ({
    ...point,
    tick: format(firstOf(month), months >= 12 ? 'MMM yy' : 'MMM'),
  }));
}

export const drawingOf = ({direction, currency, typicalAmount, category}: RecurringSeries) => ({
  by: 'payment' as const,
  series: [
    direction === 'INCOME'
      ? ({label: 'Received', tone: 'in'} as const)
      : ({label: 'Paid', tone: 'out', colour: categoryColour(category)} as const),
  ] as const,
  usual: {label: 'Usually', cents: toCents(typicalAmount)},
  currency,
});

export const chartTitle = (count: number) => `Last ${count} payments`;

export function pointsShown(
  {amountKind, transactionCount}: RecurringSeries,
  points: readonly PaymentPoint[] | undefined,
) {
  if (amountKind !== 'VARIABLE') return 0;
  const count = points?.length ?? Math.min(MOST_POINTS, transactionCount);
  return count < 2 ? 0 : count;
}

export function chartSummary(series: RecurringSeries, points: readonly PaymentPoint[]) {
  const amounts = points.map(({cents}) => cents);
  const [first, last] = [points[0], points[points.length - 1]];
  const day = formatBankTransactionCompactDate;
  const payments = `${points.length} payments from ${day(first?.date ?? null)} to ${day(last?.date ?? null)}`;
  const written = [
    `${payments},`,
    `between ${centsMoney(Math.min(...amounts), series.currency)}`,
    `and ${centsMoney(Math.max(...amounts), series.currency)}.`,
    `The dashed line marks the usual amount, ${formatWholeMoney(series.typicalAmount, series.currency)}.`,
  ].join(' ');
  return unlessHidden(written, `${payments}. The dashed line marks the usual amount.`);
}
