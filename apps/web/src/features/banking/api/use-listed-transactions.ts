import type {InfiniteData, UseInfiniteQueryResult} from '@tanstack/react-query';
import type {BankTransactionsResponse} from '@wisp/contracts';
import {useState} from 'react';

/** Rows a details panel lists at first, and how many more each Load more adds. */
const STEP = 10;

/**
 * A paged list of transactions shown ten at a time: Load more shows rows already fetched before it asks for the next
 * page, so a panel can fetch more than it lists.
 */
export function useListedTransactions(
  query: UseInfiniteQueryResult<InfiniteData<BankTransactionsResponse>>,
) {
  const loaded = query.data?.pages.flatMap((page) => page.transactions) ?? [];
  const [count, setCount] = useState(STEP);
  return {
    loaded,
    listed: loaded.slice(0, count),
    more: {
      hasNextPage: count < loaded.length || query.hasNextPage,
      isFetchingNextPage: query.isFetchingNextPage,
      isFetchNextPageError: query.isFetchNextPageError,
      error: query.error,
      fetchNextPage: async () => {
        if (count + STEP > loaded.length && query.hasNextPage) {
          const next = await query.fetchNextPage();
          if (next.isError) return;
        }
        setCount((prev) => prev + STEP);
      },
    },
  };
}
