import {useQueries} from '@tanstack/react-query';
import type {BankTransaction, BankTransactionsResponse} from '@wisp/contracts';

import {merchantQueryKeys} from '@/features/merchants/api/merchant-query-keys';
import {api} from '@/utils/api';

import {groupTotal, nearbyPayments} from '../utils/nearby-payments';
import {recurringQueryKeys} from './recurring-query-keys';

/** Whose payments stand around the open one: its recurring series, else its payee group. */
export type NearbyScope = {seriesKey: string} | {merchantGroupId: string};

const PAGE_SIZE = 5;

const page = (filter: [string, string], date: string, side: 'older' | 'newer') => {
  const params = new URLSearchParams({
    [filter[0]]: filter[1],
    [side === 'older' ? 'filter[date][to]' : 'filter[date][from]']: date,
    'sort[by]': 'date',
    'sort[order]': side === 'older' ? 'DESC' : 'ASC',
    'pagination[pageIndex]': '0',
    'pagination[pageSize]': String(PAGE_SIZE),
  });
  return api.get<BankTransactionsResponse>(`/bank-transactions?${params}`);
};

function scopeQuery(scope: NearbyScope | null): [readonly string[], [string, string] | null] {
  if (scope === null) return [merchantQueryKeys.root, null];
  if ('seriesKey' in scope)
    return [recurringQueryKeys.root, ['filter[recurringSeriesKey]', scope.seriesKey]];
  return [merchantQueryKeys.root, ['filter[merchantGroup]', scope.merchantGroupId]];
}

export function useGetNearbyTransactions(
  scope: NearbyScope | null,
  transaction: Pick<BankTransaction, 'id' | 'date'>,
) {
  const date = transaction.date;
  const [root, filter] = scopeQuery(scope);
  const [older, newer] = useQueries({
    queries: (['older', 'newer'] as const).map((side) => ({
      queryKey: [...root, 'nearby', filter, date, side],
      queryFn: () => page(filter!, date!, side),
      enabled: filter !== null && date !== null,
      refetchOnReconnect: 'always' as const,
    })),
  });
  const refetch = () => Promise.all([older.refetch(), newer.refetch()]);
  if (!older.data || !newer.data)
    return {
      shown: undefined,
      below: null,
      total: null,
      isError: older.isError || newer.isError,
      error: older.error ?? newer.error,
      refetch,
    };
  return {
    ...nearbyPayments(older.data.transactions, newer.data.transactions, transaction.id),
    total: groupTotal(older.data, newer.data, date!, PAGE_SIZE),
    isError: false,
    error: null,
    refetch,
  };
}
