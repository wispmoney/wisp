import {useQueries} from '@tanstack/react-query';
import type {BankTransaction, BankTransactionsResponse} from '@wisp/contracts';

import {merchantQueryKeys} from '@/features/merchants/api/merchant-query-keys';
import {api} from '@/utils/api';

import {nearbyPayments} from '../utils/nearby-payments';
import {recurringQueryKeys} from './recurring-query-keys';

/** Whose payments stand around the open one: its recurring series, else its payee group. */
export type NearbyScope = {seriesKey: string} | {merchantGroupId: string};

const page = (filter: [string, string], date: string, side: 'older' | 'newer') => {
  const params = new URLSearchParams({
    [filter[0]]: filter[1],
    [side === 'older' ? 'filter[date][to]' : 'filter[date][from]']: date,
    'sort[by]': 'date',
    'sort[order]': side === 'older' ? 'DESC' : 'ASC',
    'pagination[pageIndex]': '0',
    'pagination[pageSize]': '5',
  });
  return api.get<BankTransactionsResponse>(`/bank-transactions?${params}`);
};

export function useGetNearbyTransactions(
  scope: NearbyScope | null,
  transaction: Pick<BankTransaction, 'id' | 'date'>,
) {
  const date = transaction.date;
  const [root, filter]: [readonly string[], [string, string] | null] =
    scope === null
      ? [merchantQueryKeys.root, null]
      : 'seriesKey' in scope
        ? [recurringQueryKeys.root, ['filter[recurringSeriesKey]', scope.seriesKey]]
        : [merchantQueryKeys.root, ['filter[merchantGroup]', scope.merchantGroupId]];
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
      isError: older.isError || newer.isError,
      error: older.error ?? newer.error,
      refetch,
    };
  return {
    ...nearbyPayments(older.data.transactions, newer.data.transactions, transaction.id),
    isError: false,
    error: null,
    refetch,
  };
}
