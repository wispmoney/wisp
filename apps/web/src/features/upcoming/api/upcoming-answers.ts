import {type QueryClient, queryOptions, useQuery} from '@tanstack/react-query';
import type {
  RecurringExpectedQuery,
  RecurringSeriesQuery,
  ScopedRecurringExpectedPayments,
  ScopedRecurringSeriesLists,
} from '@wisp/contracts';

import {recurringQueryKeys} from '@/features/banking/api/recurring-query-keys';
import {useGetRecurringSeries} from '@/features/banking/api/use-get-recurring-series';
import {api} from '@/utils/api';
import {storeAnswer} from '@/utils/last-refresh';

import {windowOf} from '../utils/schedule';

async function readLists(queryClient: QueryClient, asOf: string) {
  const lists = await api.get<ScopedRecurringSeriesLists>(
    `/recurring-series?${new URLSearchParams({asOf} satisfies RecurringSeriesQuery)}`,
  );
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
    queryKey: recurringQueryKeys.expected(today, from, to),
    queryFn: async ({client}) => {
      const [lists, expected] = await Promise.all([
        readLists(client, today),
        readExpected({asOf: today, from, to}),
      ]);
      return {lists, expected};
    },
    refetchOnReconnect: 'always',
  });
};

export function useUpcomingAnswers(
  today: string,
  {enabled, listsOnly}: {enabled: boolean; listsOnly: boolean},
) {
  const both = useQuery({...answersQueryOptions(today), enabled});
  const onItsOwn = enabled && listsOnly && both.isError;
  const listsRead = useGetRecurringSeries(today, {enabled: onItsOwn});
  const lists = listsOnly ? listsRead.data : both.data?.lists;
  const own = onItsOwn ? listsRead : both;
  return {
    lists,
    expected: both.data?.expected,
    read: own,
    isMissing: listsOnly ? !lists : !both.data,
    isSettled:
      !!lists &&
      (listsOnly ? listsRead : both).isFetchedAfterMount &&
      both.fetchStatus === 'idle' &&
      listsRead.fetchStatus === 'idle',
  };
}
