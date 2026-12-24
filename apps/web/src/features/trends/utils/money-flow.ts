import type {BankTransactionBreakdownPart} from '@wisp/contracts';

import {categoryLabel} from '@/features/banking/utils/bank-transaction-category-meta';
import {toCents} from '@/features/dashboard/utils/money';

const SMALL_SHARE = 0.05;
const TINY_SHARE = 0.01;
const TOP_CATEGORIES = 5;

export type MoneyFlowNode = {
  key: string;
  label: string;
  cents: number;
  share: number;
  kind: 'source' | 'other-income' | 'refunds' | 'from-balance' | 'category' | 'other' | 'left-over';
  category?: string;
  source?: BankTransactionBreakdownPart;
};

export type MoneyFlow = {
  income: number;
  spending: number;
  sources: MoneyFlowNode[];
  targets: MoneyFlowNode[];
  total: number;
};

type Unshared = Omit<MoneyFlowNode, 'share'>;

const sumOf = (nodes: {cents: number}[]) => nodes.reduce((total, node) => total + node.cents, 0);
const bySize = (left: {cents: number}, right: {cents: number}) => right.cents - left.cents;

export function buildMoneyFlow({
  income,
  spending,
  sources,
  categories,
}: {
  income: number;
  spending: number;
  sources: BankTransactionBreakdownPart[];
  categories: BankTransactionBreakdownPart[];
}): MoneyFlow | null {
  const leftOver = income - spending;

  const came: Unshared[] = sources
    .map((part): Unshared => ({
      key: part.key,
      label: part.label,
      cents: toCents(part.amount),
      kind: 'source',
      source: part,
    }))
    .filter(({cents}) => cents > 0)
    .sort(bySize);
  const spent = categories.map(({amount}) => toCents(amount));
  const refunded = spent.reduce((sum, cents) => sum - Math.min(0, cents), 0);
  const refunds: Unshared[] =
    refunded > 0 ? [{key: 'refunds', label: 'Refunds', cents: refunded, kind: 'refunds'}] : [];
  const went = topCategories(
    categories
      .map((part): Unshared => ({
        key: part.key,
        label: categoryLabel(part.key),
        cents: toCents(part.amount),
        kind: 'category',
        category: part.key,
      }))
      .filter(({cents}) => cents > 0)
      .sort(bySize),
  );
  const fromBalance: Unshared[] =
    leftOver < 0
      ? [{key: 'from-balance', label: 'From your balance', cents: -leftOver, kind: 'from-balance'}]
      : [];
  if (leftOver > 0)
    went.push({key: 'left-over', label: 'Left over', cents: leftOver, kind: 'left-over'});

  if (came.length + refunds.length + went.length === 0) return null;

  const total = Math.max(sumOf([...came, ...refunds, ...fromBalance]), sumOf(went));
  const shared = (node: Unshared): MoneyFlowNode => ({...node, share: node.cents / total});
  return {
    income,
    spending,
    sources: [...drawnSources(came, total), ...large(refunds, total), ...fromBalance].map(shared),
    targets: went.map(shared),
    total,
  };
}

function drawnSources(sources: Unshared[], total: number): Unshared[] {
  const small = sources.filter(({cents}) => cents < total * SMALL_SHARE);
  const nodes: Unshared[] =
    small.length < 2
      ? sources
      : [
          ...sources.filter(({cents}) => cents >= total * SMALL_SHARE),
          {key: 'other-income', label: 'Other income', cents: sumOf(small), kind: 'other-income'},
        ];
  return large(nodes, total);
}

const large = (nodes: Unshared[], total: number) =>
  nodes.filter(({cents}) => cents >= total * TINY_SHARE);

function topCategories(categories: Unshared[]): Unshared[] {
  if (categories.length <= TOP_CATEGORIES + 1) return [...categories];
  const rest = categories.slice(TOP_CATEGORIES);
  return [
    ...categories.slice(0, TOP_CATEGORIES),
    {
      key: 'other',
      label: `${rest.length} other categories`,
      cents: sumOf(rest),
      kind: 'other',
    },
  ];
}
