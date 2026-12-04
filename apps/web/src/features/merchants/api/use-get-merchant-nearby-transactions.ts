import {useQueries} from '@tanstack/react-query';
import type {BankTransaction, BankTransactionsResponse} from '@wisp/contracts';

import {api} from '@/utils/api';

import {nearbyPayments} from '../utils/nearby-payments';
import {merchantQueryKeys} from './merchant-query-keys';

const page = (merchantGroupId: string, date: string, side: 'older' | 'newer') => {
  const params = new URLSearchParams({
    'filter[merchantGroup]': merchantGroupId,
    [side === 'older' ? 'filter[date][to]' : 'filter[date][from]']: date,
    'sort[by]': 'date',
    'sort[order]': side === 'older' ? 'DESC' : 'ASC',
    'pagination[pageIndex]': '0',
    'pagination[pageSize]': '5',
  });
  return api.get<BankTransactionsResponse>(`/bank-transactions?${params}`);
};

/** The group's payments either side of one transaction, newest first. */
export function useGetMerchantNearbyTransactions(
  merchantGroupId: string,
  transaction: Pick<BankTransaction, 'id' | 'date'>,
) {
  const date = transaction.date;
  const [older, newer] = useQueries({
    queries: (['older', 'newer'] as const).map((side) => ({
      queryKey: [...merchantQueryKeys.transactions(merchantGroupId), 'nearby', date, side],
      queryFn: () => page(merchantGroupId, date!, side),
      enabled: date !== null,
      refetchOnReconnect: 'always' as const,
    })),
  });
  if (!older.data || !newer.data)
    return {
      transactions: undefined,
      isError: older.isError || newer.isError,
      error: older.error ?? newer.error,
      refetch: () => Promise.all([older.refetch(), newer.refetch()]),
    };
  return {
    transactions: nearbyPayments(older.data.transactions, newer.data.transactions, transaction.id),
    isError: false,
    error: null,
    refetch: () => Promise.all([older.refetch(), newer.refetch()]),
  };
}
