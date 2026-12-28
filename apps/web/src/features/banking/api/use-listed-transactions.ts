import type {InfiniteData, UseInfiniteQueryResult} from '@tanstack/react-query';
import type {BankTransactionsResponse} from '@wisp/contracts';
import {useState} from 'react';

const STEP = 10;

const unique = (data: InfiniteData<BankTransactionsResponse> | undefined) => [
  ...new Map(
    (data?.pages.flatMap((page) => page.transactions) ?? []).map((row) => [row.id, row]),
  ).values(),
];

export function useListedTransactions(
  query: UseInfiniteQueryResult<InfiniteData<BankTransactionsResponse>>,
  listedFirst = STEP,
) {
  const loaded = unique(query.data);
  const [count, setCount] = useState(listedFirst);
  return {
    loaded,
    listed: loaded.slice(0, count),
    more: {
      hasNextPage: count < loaded.length || query.hasNextPage,
      fetchStatus: count < loaded.length ? 'idle' : query.fetchStatus,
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
