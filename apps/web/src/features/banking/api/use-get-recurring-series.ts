import {queryOptions, useQuery} from '@tanstack/react-query';
import type {RecurringSeriesQuery, ScopedRecurringSeriesLists} from '@wisp/contracts';

import {api} from '@/utils/api';

import {recurringQueryKeys} from './recurring-query-keys';
import {HOME_REFRESH_INTERVAL_MS} from './refresh-interval';

const recurringSeriesQueryOptions = (asOf: string) =>
  queryOptions({
    queryKey: recurringQueryKeys.lists(asOf),
    queryFn: () =>
      api.get<ScopedRecurringSeriesLists>(
        `/recurring-series?${new URLSearchParams({asOf} satisfies RecurringSeriesQuery)}`,
      ),
    refetchOnReconnect: 'always',
  });

export const useGetRecurringSeries = (asOf: string, {refresh = false, enabled = true} = {}) => {
  const {
    data,
    isPlaceholderData,
    isPending,
    isError,
    error,
    fetchStatus,
    isFetchedAfterMount,
    refetch,
  } = useQuery({
    ...recurringSeriesQueryOptions(asOf),
    enabled,
    ...(refresh && {
      refetchInterval: HOME_REFRESH_INTERVAL_MS,
      staleTime: HOME_REFRESH_INTERVAL_MS,
    }),
  });

  return {
    data,
    isPlaceholderData,
    isPending,
    isError,
    error,
    fetchStatus,
    isFetchedAfterMount,
    refetch,
  };
};
