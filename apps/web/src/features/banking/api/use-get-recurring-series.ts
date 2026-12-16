import {useQuery} from '@tanstack/react-query';
import type {RecurringSeriesLists, RecurringSeriesQuery} from '@wisp/contracts';

import {HOME_REFRESH_INTERVAL_MS} from '@/features/dashboard/api/refresh-interval';
import {api} from '@/utils/api';

import {recurringQueryKeys} from './recurring-query-keys';

/** Recurring bills and income detected in the owner's history; late and ended are judged at `asOf`. `refresh` reads them again on Home's interval. */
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
      // Data restored or kept while offline may be outdated, however recently it was fetched.
      refetchOnReconnect: 'always',
    });

  return {data, isPending, isError, error, fetchStatus, isFetchedAfterMount, refetch};
};
