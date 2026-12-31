import {
  type InfiniteData,
  type QueryClient,
  type QueryKey,
  infiniteQueryOptions,
  keepPreviousData,
  useInfiniteQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type {BANK_TRANSACTION_PAGE_SIZE_OPTIONS, BankTransactionsResponse} from '@wisp/contracts';

import {api} from '@/utils/api';
import {lastRead} from '@/utils/last-read';

const PAGE_SIZE = 20;

const isOnFirstPage = (data: InfiniteData<BankTransactionsResponse> | undefined) =>
  (data?.pages.length ?? 1) <= 1;

const firstOf = ({
  pages,
  pageParams,
}: InfiniteData<BankTransactionsResponse, number>): InfiniteData<
  BankTransactionsResponse,
  number
> => ({pages: pages.slice(0, 1), pageParams: pageParams.slice(0, 1)});

type TransactionPagesOptions = {
  refetchInterval?: number;
  staleTime?: number;
  pageSize?: (typeof BANK_TRANSACTION_PAGE_SIZE_OPTIONS)[number];
  keepPrevious?: boolean;
  startsFrom?: QueryKey;
  startsWithOnePage?: boolean;
  enabled?: boolean;
  keepsOffDevice?: boolean;
};

const transactionPagesQueryOptions = (
  client: QueryClient,
  queryKey: QueryKey,
  filters: Record<string, string> | URLSearchParams,
  {
    refetchInterval,
    staleTime,
    pageSize = PAGE_SIZE,
    keepPrevious,
    startsFrom,
    startsWithOnePage = false,
    enabled,
    keepsOffDevice = false,
  }: TransactionPagesOptions = {},
) => {
  // eslint-disable-next-line @tanstack/query/exhaustive-deps -- each caller's key already names what its filters select
  return infiniteQueryOptions({
    queryKey,
    queryFn: ({pageParam, signal}) => {
      const params = new URLSearchParams(filters);
      params.set('pagination[pageIndex]', String(pageParam));
      params.set('pagination[pageSize]', String(pageSize));
      return api.get<BankTransactionsResponse>(`/bank-transactions?${params}`, {signal});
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
    initialData: () => {
      const pages =
        startsFrom && lastRead<InfiniteData<BankTransactionsResponse, number>>(client, startsFrom);
      return pages && startsWithOnePage ? firstOf(pages) : pages;
    },
    initialDataUpdatedAt: 0,
    refetchOnReconnect: 'always',
    meta: keepsOffDevice ? {background: true} : undefined,
  });
};

export const useTransactionPages = (
  queryKey: QueryKey,
  filters: Record<string, string> | URLSearchParams,
  options?: TransactionPagesOptions,
) => useInfiniteQuery(transactionPagesQueryOptions(useQueryClient(), queryKey, filters, options));
