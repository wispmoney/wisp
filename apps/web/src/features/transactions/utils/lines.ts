import type {BankTransactionTotals} from '@wisp/contracts';
import {format, isSameYear, isToday, isYesterday, parseISO} from 'date-fns';

import type {BankTransactionFilterParams} from '@/features/banking/types/bank-transaction';
import {countLabel} from '@/utils/count-label';
import {datedDayLabel, dayLabel} from '@/utils/day-labels';
import {netAmount} from '@/utils/format-currency';
import {formatMoney} from '@/utils/money';

export const transactionCount = (count: number) => countLabel(count, 'transaction');

export const similarLeftAsIs = (count: number) =>
  `${countLabel(count, 'similar transaction')} ${count === 1 ? 'stays as it was' : 'stay as they were'}, because your choices changed.`;

export function dayTitle(day: string, today: Date) {
  if (!day) return 'No date';
  const date = parseISO(day);
  if (isToday(date)) return 'Today';
  if (isYesterday(date)) return 'Yesterday';
  return format(date, isSameYear(date, today) ? 'EEE d MMM' : 'EEE d MMM yyyy');
}

export function dayName(day: string, today: Date) {
  if (!day) return 'No date';
  const date = parseISO(day);
  return format(date, isSameYear(date, today) ? 'EEEE d MMMM' : 'EEEE d MMMM yyyy');
}

export function isWithinYear(range: BankTransactionFilterParams['date'], today: string) {
  if (!range?.from || !range.to) return false;
  return [range.from, range.to].every((day) => isSameYear(parseISO(day), parseISO(today)));
}

export function shortDate(day: string | null, withYear: boolean) {
  if (!day) return '';
  return withYear ? datedDayLabel(day) : dayLabel(day);
}

export function summaryFigure(
  {spending, income, net}: Pick<BankTransactionTotals, 'spending' | 'income' | 'net'>,
  currency: string,
  cashFlows: BankTransactionFilterParams['cashFlows'],
) {
  const only = cashFlows?.length === 1 ? cashFlows[0] : undefined;
  if (only === 'SPENDING') return {label: 'Spent', text: formatMoney(spending, currency)};
  if (only === 'INCOME') return {label: 'Received', text: formatMoney(income, currency)};
  return {label: 'Left over', text: netAmount(Number(net), currency)};
}

export const missingAmountsOf = ({
  excluded,
  baseCurrency,
}: Pick<BankTransactionTotals, 'excluded' | 'baseCurrency'>) => ({
  count: excluded.missingBaseAmount,
  currency: baseCurrency,
  to: '/transactions' as const,
  search: (prev: object) => ({...prev, baseAmount: 'MISSING' as const}),
  'data-testid': 'missing-base-amounts-link',
});
