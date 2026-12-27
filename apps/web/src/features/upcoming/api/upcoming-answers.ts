import {type QueryClient, queryOptions, useQuery} from '@tanstack/react-query';
import type {RecurringExpectedQuery, ScopedRecurringExpectedPayments} from '@wisp/contracts';
import {useMemo} from 'react';

import {recurringQueryKeys} from '@/features/banking/api/recurring-query-keys';
import {
  readRecurringSeries,
  useGetRecurringSeries,
} from '@/features/banking/api/use-get-recurring-series';
import {api} from '@/utils/api';
import {storeAnswer} from '@/utils/last-refresh';

import {windowOf, withNewestHidden} from '../utils/schedule';

async function readLists(queryClient: QueryClient, asOf: string, signal: AbortSignal) {
  const lists = await readRecurringSeries(asOf);
  signal.throwIfAborted();
  storeAnswer(queryClient, recurringQueryKeys.lists(asOf), lists);
  return lists;
}

const readExpected = (query: RecurringExpectedQuery) =>
  api.get<ScopedRecurringExpectedPayments>(
    `/recurring-series/expected?${new URLSearchParams(query)}`,
  );

const answersQueryOptions = (today: string) => {
  const {from, to} = windowOf(today);
  return queryOptions({
    queryKey: recurringQueryKeys.listsAndExpected(today, from, to),
    queryFn: async ({client, signal}) => {
      const [lists, expected] = await Promise.all([
        readLists(client, today, signal),
        readExpected({asOf: today, from, to}),
      ]);
      return {lists, expected};
    },
    refetchOnReconnect: 'always',
  });
};

export function useUpcomingAnswers(
  today: string,
  {enabled, readsLists}: {enabled: boolean; readsLists: boolean},
) {
  const both = useQuery({...answersQueryOptions(today), enabled});
  const onItsOwn = enabled && readsLists && both.isError;
  const listsRead = useGetRecurringSeries(today, {enabled: onItsOwn});
  const {data} = both;
  const newest = listsRead.data;
  const answers = useMemo(() => data && withNewestHidden(data, newest), [data, newest]);
  const lists = readsLists ? newest : answers?.lists;
  return {
    lists,
    answers,
    read: both,
    listsRead: onItsOwn ? listsRead : both,
    isSettled:
      !!lists &&
      (readsLists ? listsRead : both).isFetchedAfterMount &&
      both.fetchStatus === 'idle' &&
      listsRead.fetchStatus === 'idle',
  };
}
