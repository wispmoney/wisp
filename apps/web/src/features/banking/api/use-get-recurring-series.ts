import {useQuery} from '@tanstack/react-query';
import type {RecurringSeriesLists, RecurringSeriesQuery} from '@wisp/contracts';

import {HOME_REFRESH_INTERVAL_MS} from '@/features/dashboard/api/refresh-interval';
import {api} from '@/utils/api';

import {recurringQueryKeys} from './recurring-query-keys';

export const useGetRecurringSeries = (asOf: string, {refresh = false} = {}) => {
  const {data, isPending, isError, error, fetchStatus, isFetchedAfterMount, refetch} =
    useQuery<RecurringSeriesLists>({
      queryKey: recurringQueryKeys.lists(asOf),
      queryFn: () =>
        api.get<RecurringSeriesLists>(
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
