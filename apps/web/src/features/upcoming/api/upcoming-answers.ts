import {queryOptions, skipToken, useQuery} from '@tanstack/react-query';
import type {
  RecurringExpectedPayment,
  RecurringExpectedQuery,
  ScopedRecurringExpectedPayments,
} from '@wisp/contracts';

import {recurringQueryKeys} from '@/features/banking/api/recurring-query-keys';
import {useGetRecurringSeries} from '@/features/banking/api/use-get-recurring-series';
import {api} from '@/utils/api';

import {daysPastNextMonth} from '../utils/schedule';

const pastQueryOptions = (query: RecurringExpectedQuery | null, listsReadAt: number) =>
  queryOptions({
    queryKey: recurringQueryKeys.expected(query, listsReadAt),
    queryFn: query
      ? () =>
          api.get<ScopedRecurringExpectedPayments>(
            `/recurring-series/expected?${new URLSearchParams(query)}`,
          )
      : skipToken,
  });

const NONE: RecurringExpectedPayment[] = [];

export function useUpcomingAnswers(today: string, {enabled}: {enabled: boolean}) {
  const read = useGetRecurringSeries(today, {enabled});
  const {data: lists, dataUpdatedAt, isFetchedAfterMount, fetchStatus} = read;
  const days = daysPastNextMonth(today);
  const past = useQuery(
    pastQueryOptions(lists && days ? {asOf: today, ...days} : null, dataUpdatedAt),
  );
  return {
    read,
    lists,
    past: days ? past.data?.payments : NONE,
    isSettled: lists !== undefined && isFetchedAfterMount && fetchStatus === 'idle',
  };
}
