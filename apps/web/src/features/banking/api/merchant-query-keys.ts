import type {CashFlowInterval} from '@wisp/contracts';

import {choiceKey} from './aggregate-query-keys';
import type {ReportChoice} from './report-scope';

export const merchantQueryKeys = {
  root: ['merchants'] as const,
  list: (
    search: string,
    range: {from: string; to: string} | null,
    limit: number,
    category: string | undefined,
  ) => [...merchantQueryKeys.root, 'list', search, range, limit, category ?? null] as const,
  inCategory: (
    category: string,
    asOf: string,
    accounts: string[] | undefined,
    range: {from: string; to: string} | undefined,
  ) => [...merchantQueryKeys.root, 'in-category', category, asOf, accounts ?? null, range] as const,
  optionLists: () => [...merchantQueryKeys.root, 'options'] as const,
  options: (search: string) => [...merchantQueryKeys.optionLists(), search] as const,
  detail: (id: string) => [...merchantQueryKeys.root, 'detail', id] as const,
  periods: (id: string, interval: CashFlowInterval, from: string, to: string, asOf: string) =>
    [...merchantQueryKeys.root, 'periods', id, interval, from, to, asOf] as const,
  ranking: (asOf: string, choice: ReportChoice) =>
    [...merchantQueryKeys.root, 'ranking', ...choiceKey(asOf, choice)] as const,
  transactions: (id: string) => [...merchantQueryKeys.root, 'transactions', id] as const,
};
