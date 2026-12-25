import {useQuery} from '@tanstack/react-query';
import type {RecurringSeriesQuery, ScopedRecurringSeriesLists} from '@wisp/contracts';

import {api} from '@/utils/api';

import {recurringQueryKeys} from './recurring-query-keys';
import {HOME_REFRESH_INTERVAL_MS} from './refresh-interval';

export const useGetRecurringSeries = (asOf: string, {refresh = false} = {}) => {
  const {data, isPending, isError, error, fetchStatus, isFetchedAfterMount, refetch} =
    useQuery<ScopedRecurringSeriesLists>({
      queryKey: recurringQueryKeys.lists(asOf),
      queryFn: () =>
        api.get<ScopedRecurringSeriesLists>(
          `/recurring-series?${new URLSearchParams({asOf} satisfies RecurringSeriesQuery)}`,
        ),
      ...(refresh && {
        refetchInterval: HOME_REFRESH_INTERVAL_MS,
        staleTime: HOME_REFRESH_INTERVAL_MS,
      }),
      refetchOnReconnect: 'always',
    });

  return {data, isPending, isError, error, fetchStatus, isFetchedAfterMount, refetch};
};
