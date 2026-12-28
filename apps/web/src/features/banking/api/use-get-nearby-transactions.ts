import {queryOptions, useQueries} from '@tanstack/react-query';
import type {BankTransaction, BankTransactionsResponse} from '@wisp/contracts';

import {useHeldFailure} from '@/hooks/use-held-failure';
import {api} from '@/utils/api';

import {groupTotal, nearbyPayments} from '../utils/nearby-payments';
import {merchantQueryKeys} from './merchant-query-keys';
import {recurringQueryKeys} from './recurring-query-keys';

export type NearbyScope = {recurringSeriesKey: string} | {merchantGroup: string};

const PAGE_SIZE = 5;

function nearbyQueryOptions(scope: NearbyScope | null, date: string, side: 'older' | 'newer') {
  const ofMerchant = scope !== null && 'merchantGroup' in scope;
  const root = ofMerchant ? merchantQueryKeys.root : recurringQueryKeys.root;
  const params = new URLSearchParams({
    ...Object.fromEntries(
      Object.entries(scope ?? {}).map(([name, value]) => [`filter[${name}]`, value]),
    ),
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
    enabled: scope !== null,
  });
}

export function useGetNearbyTransactions(scope: NearbyScope | null, opened: BankTransaction) {
  const date = opened.date ?? '';
  const [older, newer] = useQueries({
    queries: [nearbyQueryOptions(scope, date, 'older'), nearbyQueryOptions(scope, date, 'newer')],
  });
  const [unread, other] = older.data ? [newer, older] : [older, newer];
  const failure = useHeldFailure(unread, {section: {missing: false, reads: [other]}});
  const nearby = older.data &&
    newer.data && {
      ...nearbyPayments(older.data.transactions, newer.data.transactions, opened),
      total: groupTotal(older.data, newer.data, date, PAGE_SIZE),
    };
  return {nearby, failure};
}
