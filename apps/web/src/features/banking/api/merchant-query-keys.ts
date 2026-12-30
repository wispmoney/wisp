import type {CashFlowInterval, DateRange} from '@wisp/contracts';

import {choiceKey} from './aggregate-query-keys';
import type {ReportChoice} from './report-scope';

type InCategory = [
  list: 'top' | 'all',
  period: string,
  category: string,
  asOf: string,
  accounts: string[] | undefined,
];

export const merchantQueryKeys = {
  root: ['merchants'] as const,
  inPeriod: (...[list, period, category, asOf, accounts]: InCategory) =>
    [
      ...merchantQueryKeys.root,
      'in-category',
      list,
      period,
      category,
      asOf,
      accounts ?? null,
    ] as const,
  inCategory: (range: DateRange | undefined, ...read: InCategory) =>
    [...merchantQueryKeys.inPeriod(...read), range] as const,
  optionLists: () => [...merchantQueryKeys.root, 'options'] as const,
  options: (search: string) => [...merchantQueryKeys.optionLists(), search] as const,
  matching: (search: string, limit: number) =>
    [...merchantQueryKeys.optionLists(), search, limit] as const,
  detail: (id: string) => [...merchantQueryKeys.root, 'detail', id] as const,
  periods: (id: string, interval: CashFlowInterval, from: string, to: string) =>
    [...merchantQueryKeys.root, 'periods', id, interval, from, to] as const,
  ranking: (asOf: string, choice: ReportChoice) =>
    [...merchantQueryKeys.root, 'ranking', ...choiceKey(asOf, choice)] as const,
  transactionsRoot: ['merchants', 'transactions'] as const,
  transactions: (id: string) => [...merchantQueryKeys.transactionsRoot, id] as const,
};
