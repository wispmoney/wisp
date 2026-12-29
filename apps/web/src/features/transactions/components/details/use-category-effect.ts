import type {
  BankTransaction,
  BankTransactionCategory,
  BankTransactionCategoryImpact,
} from '@wisp/contracts';

import {toBankTransactionCategory} from '@/features/banking/utils/formatters';
import {groupBy} from '@/utils/group-by';

import {useMonthSpending} from './use-month-spending';

type SimilarRow = BankTransactionCategoryImpact['transactions'][number];
type Move = {amount: number; from: string | null; to: string | null};
type Amounts = Map<string, number>;

export type EffectLine = {key: string; was: number; will: number; moves: boolean; room: number[]};
export type CategoryEffect = ReturnType<typeof useCategoryEffect>;

export const UNCATEGORIZED = 'UNCATEGORIZED';

export function presentCategory(category: string | null) {
  const known = toBankTransactionCategory(category);
  return !known || known === 'NEEDS_REVIEW' ? UNCATEGORIZED : known;
}

const counted = (
  row: Pick<BankTransaction, 'leftOutOfTotals' | 'bankAccountHidden' | 'amountInBaseCurrency'>,
) => !row.leftOutOfTotals && !row.bankAccountHidden && row.amountInBaseCurrency !== null;

function spendingKey(amount: number, category: string | null) {
  if (amount >= 0 && category !== 'REFUND') return null;
  return presentCategory(category);
}

const move = (amount: number, current: string | null, target: BankTransactionCategory): Move => ({
  amount: -amount,
  from: spendingKey(amount, current),
  to: spendingKey(amount, target),
});

function changesBy(moves: Move[]) {
  const changes = moves.flatMap(({amount, from, to}) => [
    ...(from ? [{key: from, change: -amount}] : []),
    ...(to ? [{key: to, change: amount}] : []),
  ]);
  const sumOf = (those: typeof changes): Amounts =>
    new Map(
      [...groupBy(those, ({key}) => key)].map(([key, group]) => [
        key,
        group.reduce((cents, {change}) => cents + Math.round(change * 100), 0) / 100,
      ]),
    );
  return {
    all: sumOf(changes),
    up: sumOf(changes.filter(({change}) => change > 0)),
    down: sumOf(changes.filter(({change}) => change < 0)),
  };
}

export function useCategoryEffect({
  transaction,
  category,
  similar,
  ticked,
}: {
  transaction: BankTransaction;
  category: BankTransactionCategory;
  similar: SimilarRow[];
  ticked: string[];
}) {
  const {breakdown, failed, refetch, name, inPeriod, from, covers, inAnotherMonth} =
    useMonthSpending(transaction);
  const own = transaction.cashFlowTreatment === 'INTERNAL' ? [] : [transaction];
  const movesOf = (rows: (BankTransaction | SimilarRow)[]) =>
    rows
      .filter((row) => counted(row) && covers(row.date))
      .map((row) => move(Number(row.amountInBaseCurrency), row.category, category))
      .filter((row) => row.from !== row.to);
  const period = breakdown?.periods.find((candidate) => candidate.start === from);
  const elsewhere = similar.filter((row) => counted(row) && inAnotherMonth(row.date));
  const before: Amounts = new Map(period?.parts.map((part) => [part.key, Number(part.amount)]));
  const {all} = changesBy(movesOf([...own, ...similar.filter(({id}) => ticked.includes(id))]));
  const possible = movesOf([...own, ...similar]);
  const {up, down} = changesBy(possible);
  const lines = new Map(
    [...new Set(possible.flatMap(({from, to}) => [from, to]))]
      .filter((key) => key !== null)
      .map((key): [string, EffectLine] => {
        const was = before.get(key) ?? 0;
        return [
          key,
          {
            key,
            was,
            will: was + (all.get(key) ?? 0),
            moves: all.has(key),
            room: [up, down].map((most) => was + (most.get(key) ?? 0)),
          },
        ];
      }),
  );
  const above = [presentCategory(transaction.category), category].flatMap(
    (key) => lines.get(key) ?? [],
  );
  return {
    name,
    inPeriod,
    failed,
    refetch,
    currency: breakdown?.baseCurrency,
    above,
    elsewhere: {
      ticked: elsewhere.filter(({id}) => ticked.includes(id)).length,
      most: elsewhere.length,
    },
    hasEffect: lines.size > 0,
    underTick: (key: string) =>
      above.some((line) => line.key === key) ? undefined : lines.get(key),
  };
}
