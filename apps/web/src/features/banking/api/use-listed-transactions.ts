import type {InfiniteData, UseInfiniteQueryResult} from '@tanstack/react-query';
import type {BankTransactionsResponse} from '@wisp/contracts';
import {useState} from 'react';

const STEP = 10;

// Pages are read by offset, so a payment synced between two reads comes again at the top of the next one.
const unique = (data: InfiniteData<BankTransactionsResponse> | undefined) => [
  ...new Map(
    (data?.pages.flatMap((page) => page.transactions) ?? []).map((row) => [row.id, row]),
  ).values(),
];

/**
 * A paged list of transactions shown ten at a time: Load more shows rows already fetched before it asks for the next
 * page, so a panel can fetch more than it lists.
 */
export function useListedTransactions(
  query: UseInfiniteQueryResult<InfiniteData<BankTransactionsResponse>>,
) {
  const loaded = unique(query.data);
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
        let rows = loaded.length;
        let more = query.hasNextPage;
        while (count + STEP > rows && more) {
          const next = await query.fetchNextPage();
          if (next.isError) return;
          rows = unique(next.data).length;
          more = next.hasNextPage;
        }
        setCount((prev) => prev + STEP);
      },
    },
  };
}
