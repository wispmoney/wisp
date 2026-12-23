import type {CashFlowInterval} from '@wisp/contracts';

export const merchantQueryKeys = {
  root: ['merchants'] as const,
  list: (
    search: string,
    range: {from: string; to: string} | null,
    limit: number,
    category: string | undefined,
  ) => [...merchantQueryKeys.root, 'list', search, range, limit, category ?? null] as const,
  optionLists: () => [...merchantQueryKeys.root, 'options'] as const,
  options: (search: string) => [...merchantQueryKeys.optionLists(), search] as const,
  detail: (id: string) => [...merchantQueryKeys.root, 'detail', id] as const,
  periods: (id: string, interval: CashFlowInterval, from: string, to: string, asOf: string) =>
    [...merchantQueryKeys.root, 'periods', id, interval, from, to, asOf] as const,
  ranking: (interval: CashFlowInterval, period: string, asOf: string) =>
    [...merchantQueryKeys.root, 'ranking', interval, period, asOf] as const,
  transactions: (id: string) => [...merchantQueryKeys.root, 'transactions', id] as const,
};
