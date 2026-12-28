import type {BankTransaction, BankTransactionCategory} from '@wisp/contracts';

import {categoryOf} from '@/features/banking/utils/transaction-lines';
import {signedAmount} from '@/utils/format-currency';

type Payment = Pick<
  BankTransaction,
  | 'id'
  | 'date'
  | 'merchantGroupId'
  | 'direction'
  | 'amount'
  | 'currency'
  | 'amountInBaseCurrency'
  | 'categorySuggestions'
>;

export type CategorizeStep<Row extends Payment = BankTransaction> = {
  id: string;
  payments: [Row, ...Row[]];
  convertedTo: string | null;
  suggestions: BankTransactionCategory[];
};

const MOST_SUGGESTIONS = 3;

function mostSuggested(payments: Payment[]) {
  const found = new Map<BankTransactionCategory, {count: number; places: number}>();
  for (const {categorySuggestions} of payments)
    categorySuggestions.forEach((category, place) => {
      const {count, places} = found.get(category) ?? {count: 0, places: 0};
      found.set(category, {count: count + 1, places: places + place});
    });
  return [...found]
    .sort(([, a], [, b]) => b.count - a.count || a.places / a.count - b.places / b.count)
    .slice(0, MOST_SUGGESTIONS)
    .map(([category]) => category);
}

const newestFirst = (a: Payment, b: Payment) => (b.date ?? '').localeCompare(a.date ?? '');

export function stepsOf<Row extends Payment>(
  rows: Row[],
  convertedTo: string | null,
): CategorizeStep<Row>[] {
  const groups = new Map<string, [Row, ...Row[]]>();
  for (const row of rows) {
    const key = row.merchantGroupId ? `${row.merchantGroupId}:${row.direction}` : row.id;
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return [...groups.values()]
    .map((group) => group.sort(newestFirst))
    .sort((a, b) => b.length - a.length || newestFirst(a[0], b[0]))
    .map((payments) => ({
      id: payments[0].id,
      payments,
      convertedTo,
      suggestions: mostSuggested(payments),
    }));
}

const SMALLEST_PARTS = 10_000;

const sum = (amounts: (string | null)[]) =>
  amounts.reduce((total, amount) => total + Math.round(Number(amount) * SMALLEST_PARTS), 0) /
  SMALLEST_PARTS;

export function totalOf(
  payments: Pick<Payment, 'amount' | 'currency' | 'amountInBaseCurrency'>[],
  mainCurrency: string | null,
): string | null {
  const [first] = payments;
  if (!first) return null;
  const {currency} = first;
  if (payments.every((payment) => payment.currency === currency))
    return signedAmount(sum(payments.map(({amount}) => amount)), currency);
  if (!mainCurrency || payments.some(({amountInBaseCurrency}) => amountInBaseCurrency === null))
    return null;
  return signedAmount(
    sum(payments.map(({amountInBaseCurrency}) => amountInBaseCurrency)),
    mainCurrency,
  );
}

export function withAmountsIn(
  mainCurrency: string | null,
  {payments, convertedTo}: CategorizeStep,
  merchantRows: BankTransaction[] = [],
): BankTransaction[] {
  const read = new Map(
    merchantRows.map(({id, amountInBaseCurrency}) => [id, amountInBaseCurrency]),
  );
  return payments.map((payment) => {
    const known = convertedTo === mainCurrency ? payment.amountInBaseCurrency : null;
    return {...payment, amountInBaseCurrency: read.get(payment.id) ?? known};
  });
}

export function alreadyIn(rows: BankTransaction[], step: CategorizeStep) {
  const own = new Set(step.payments.map(({id}) => id));
  const groups = new Map<BankTransactionCategory, BankTransaction[]>();
  for (const row of rows) {
    if (own.has(row.id) || row.direction !== step.payments[0].direction) continue;
    if (!row.category || categoryOf(row).kind !== 'category') continue;
    groups.set(row.category, [...(groups.get(row.category) ?? []), row]);
  }
  return [...groups]
    .map(([category, payments]) => ({category, payments: payments.sort(newestFirst)}))
    .sort((a, b) => b.payments.length - a.payments.length);
}
