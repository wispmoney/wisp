import type {BankTransaction, BankTransactionTotals} from '@wisp/contracts';
import {format, isSameYear, isToday, isYesterday, parseISO} from 'date-fns';

import type {BankTransactionFilterParams} from '@/features/banking/types/bank-transaction';
import {
  formatBankTransactionActivity,
  formatBankTransactionCategory,
  isUncategorized,
} from '@/features/banking/utils/formatters';
import {amountRoundsToZero, getCurrencyFormatter} from '@/utils/format-currency';
import {formatMoney} from '@/utils/money';

export const countLabel = (count: number) =>
  `${count.toLocaleString()} ${count === 1 ? 'transaction' : 'transactions'}`;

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
  return format(parseISO(day), withYear ? 'd MMM yyyy' : 'd MMM');
}

export function signedAmount(amount: number, currency: string) {
  const zero = amountRoundsToZero(amount, currency);
  const text = getCurrencyFormatter(currency).format(zero ? 0 : amount);
  return !zero && amount > 0 ? `+${text}` : text;
}

const FEWEST_ROOM = {count: 8888, digits: 6};

function figureLabel(cashFlows: BankTransactionFilterParams['cashFlows']) {
  const only = cashFlows?.length === 1 ? cashFlows[0] : undefined;
  if (only === 'SPENDING') return 'Spent';
  return only === 'INCOME' ? 'Received' : 'Left over';
}

export function summaryFigure(
  {spending, income, net}: Pick<BankTransactionTotals, 'spending' | 'income' | 'net'>,
  currency: string,
  cashFlows: BankTransactionFilterParams['cashFlows'],
) {
  const label = figureLabel(cashFlows);
  if (label === 'Spent') return {label, text: formatMoney(spending, currency)};
  if (label === 'Received') return {label, text: formatMoney(income, currency)};
  return {label, text: signedAmount(Number(net), currency)};
}

export function longestSummary({
  currency,
  cashFlows,
  loaded,
  total,
}: {
  currency: string;
  cashFlows: BankTransactionFilterParams['cashFlows'];
  loaded: Pick<BankTransaction, 'amountInBaseCurrency'>[];
  total: number;
}) {
  const sum = loaded.reduce((all, row) => all + Math.abs(Number(row.amountInBaseCurrency)), 0);
  const estimate = loaded.length > 0 ? (sum / loaded.length) * total : 0;
  const digits = Math.max(FEWEST_ROOM.digits, Math.trunc(estimate).toString().length);
  const most = `${'8'.repeat(digits)}.88`;
  const {label, text} = summaryFigure(
    {spending: most, income: most, net: `-${most}`},
    currency,
    cashFlows,
  );
  return `${countLabel(Math.max(FEWEST_ROOM.count, total))} · ${label} ${text}`;
}

export type SecondAmount =
  {state: 'known'; label: string; text: string} | {state: 'waiting'; text: string};
export type MainCurrency =
  'loading' | {currency: string | null; recalculating: boolean} | undefined;

export function secondAmount(
  {
    amount,
    currency,
    amountInBaseCurrency,
    instructedAmount,
    instructedCurrency,
  }: Pick<
    BankTransaction,
    'amount' | 'currency' | 'amountInBaseCurrency' | 'instructedAmount' | 'instructedCurrency'
  >,
  main: MainCurrency,
): SecondAmount | undefined {
  const original =
    instructedAmount && instructedCurrency && instructedCurrency !== currency
      ? signedAmount(
          Math.sign(Number(amount)) * Math.abs(Number(instructedAmount)),
          instructedCurrency,
        )
      : null;
  if (main === 'loading') {
    if (amountInBaseCurrency === null) return undefined;
    if (Number(amountInBaseCurrency) !== Number(amount))
      return {state: 'waiting', text: signedAmount(Number(amountInBaseCurrency), currency)};
    return original ? {state: 'waiting', text: original} : undefined;
  }
  if (!main?.currency) return undefined;
  if (currency === main.currency)
    return original ? {state: 'known', label: 'Original amount', text: original} : undefined;
  if (main.recalculating || amountInBaseCurrency === null) return undefined;
  return {
    state: 'known',
    label: 'In your main currency',
    text: signedAmount(Number(amountInBaseCurrency), main.currency),
  };
}

export function categoryOf(transaction: BankTransaction) {
  const activity = formatBankTransactionActivity(transaction);
  if (activity) return {label: activity, kind: 'activity' as const};
  if (isUncategorized(transaction)) return {label: 'Uncategorized', kind: 'uncategorized' as const};
  if (transaction.categoryWaitingUntil !== null)
    return {
      label: transaction.category
        ? `${formatBankTransactionCategory(transaction.category)} · Waiting`
        : 'Waiting',
      kind: 'waiting' as const,
    };
  if (!transaction.category && ['PENDING', 'PROCESSING'].includes(transaction.categoryStatus))
    return {label: 'Categorizing…', kind: 'waiting' as const};
  return {
    label: formatBankTransactionCategory(transaction.category),
    kind: 'category' as const,
  };
}
