import {
  type InfiniteData,
  type QueryKey,
  keepPreviousData,
  useInfiniteQuery,
} from '@tanstack/react-query';
import type {BANK_TRANSACTION_PAGE_SIZE_OPTIONS, BankTransactionsResponse} from '@wisp/contracts';

import {api} from '@/utils/api';

const PAGE_SIZE = 20;

const isOnFirstPage = (data: InfiniteData<BankTransactionsResponse> | undefined) =>
  (data?.pages.length ?? 1) <= 1;

type TransactionPagesOptions = {
  refetchInterval?: number;
  staleTime?: number;
  pageSize?: (typeof BANK_TRANSACTION_PAGE_SIZE_OPTIONS)[number];
  keepPrevious?: boolean;
  enabled?: boolean;
};

export const useTransactionPages = (
  queryKey: QueryKey,
  filters: Record<string, string> | URLSearchParams,
  {
    refetchInterval,
    staleTime,
    pageSize = PAGE_SIZE,
    keepPrevious,
    enabled,
  }: TransactionPagesOptions = {},
) =>
  // eslint-disable-next-line @tanstack/query/exhaustive-deps -- each caller's key already names what its filters select
  useInfiniteQuery({
    queryKey,
    queryFn: ({pageParam}) => {
      const params = new URLSearchParams(filters);
      params.set('pagination[pageIndex]', String(pageParam));
      params.set('pagination[pageSize]', String(pageSize));
      return api.get<BankTransactionsResponse>(`/bank-transactions?${params}`);
    },
    initialPageParam: 0,
    getNextPageParam: (lastPage, pages) =>
      pages.length * pageSize < lastPage.total && lastPage.transactions.length > 0
        ? pages.length
        : undefined,
    refetchInterval:
      refetchInterval === undefined
        ? undefined
        : (query) => (isOnFirstPage(query.state.data) ? refetchInterval : false),
    staleTime,
    enabled,
    placeholderData: keepPrevious ? keepPreviousData : undefined,
    refetchOnReconnect: 'always',
  });
