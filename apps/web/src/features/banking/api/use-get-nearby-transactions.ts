import {queryOptions, useQueries} from '@tanstack/react-query';
import type {BankTransaction, BankTransactionsResponse} from '@wisp/contracts';

import {useHeldFailure} from '@/hooks/use-held-failure';
import {api} from '@/utils/api';

import {groupTotal, nearbyPayments} from '../utils/nearby-payments';
import {merchantQueryKeys} from './merchant-query-keys';
import {recurringQueryKeys} from './recurring-query-keys';

export type NearbyScope = {recurringSeriesKey: string} | {merchantGroup: string};

const PAGE_SIZE = 5;

function nearbyQueryOptions(scope: NearbyScope, date: string, side: 'older' | 'newer') {
  const ofMerchant = 'merchantGroup' in scope;
  const root = ofMerchant ? merchantQueryKeys.root : recurringQueryKeys.root;
  const params = new URLSearchParams({
    ...(ofMerchant
      ? {'filter[merchantGroup]': scope.merchantGroup}
      : {'filter[recurringSeriesKey]': scope.recurringSeriesKey}),
    [side === 'older' ? 'filter[date][to]' : 'filter[date][from]']: date,
    'sort[by]': 'date',
    'sort[order]': side === 'older' ? 'DESC' : 'ASC',
    'pagination[pageIndex]': '0',
    'pagination[pageSize]': String(PAGE_SIZE),
  }).toString();
  return queryOptions({
    queryKey: [...root, 'nearby', params],
    queryFn: () => api.get<BankTransactionsResponse>(`/bank-transactions?${params}`),
    refetchOnReconnect: 'always',
  });
}

export function useGetNearbyTransactions(
  scope: NearbyScope,
  {id, date}: Pick<BankTransaction, 'id'> & {date: string},
) {
  const [older, newer] = useQueries({
    queries: [nearbyQueryOptions(scope, date, 'older'), nearbyQueryOptions(scope, date, 'newer')],
  });
  const failure = useHeldFailure(older, {
    section: {missing: newer.data === undefined, reads: [newer]},
  });
  const nearby = older.data &&
    newer.data && {
      ...nearbyPayments(older.data.transactions, newer.data.transactions, id),
      total: groupTotal(older.data, newer.data, date, PAGE_SIZE),
    };
  return {nearby, failure};
}
