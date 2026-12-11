import {type QueryKey, keepPreviousData, useInfiniteQuery} from '@tanstack/react-query';
import type {BankTransactionsResponse} from '@wisp/contracts';

import {api} from '@/utils/api';

/** Transactions per "Load more" unless the caller picks another of the page sizes the API accepts. */
const PAGE_SIZE = 20;
/** A details panel's list of payments loads fewer at a time than a page of them. */
export const PANEL_PAGE_SIZE = 10;

type TransactionPagesOptions = {
  refetchInterval?: number;
  staleTime?: number;
  pageSize?: number;
  keepPrevious?: boolean;
};

export const useTransactionPages = (
  queryKey: QueryKey,
  filters: Record<string, string> | URLSearchParams,
  {refetchInterval, staleTime, pageSize = PAGE_SIZE, keepPrevious}: TransactionPagesOptions = {},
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
    // A refresh refetches every loaded page in turn, so only a list still on its first page polls.
    refetchInterval:
      refetchInterval === undefined
        ? undefined
        : (query) => ((query.state.data?.pages.length ?? 1) > 1 ? false : refetchInterval),
    staleTime,
    placeholderData: keepPrevious ? keepPreviousData : undefined,
    refetchOnReconnect: 'always',
  });
