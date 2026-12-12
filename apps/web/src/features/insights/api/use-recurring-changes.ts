import {useQuery} from '@tanstack/react-query';
import type {RecurringChanges, RecurringChangesQuery} from '@wisp/contracts';

import {recurringQueryKeys} from '@/features/banking/api/recurring-query-keys';
import {HOME_REFRESH_INTERVAL_MS} from '@/features/dashboard/api/refresh-interval';
import {api} from '@/utils/api';

export function useRecurringChanges(month: string, asOf: string) {
  const {data, isError, error, refetch} = useQuery({
    queryKey: recurringQueryKeys.changes(month, asOf),
    queryFn: () => {
      const params = new URLSearchParams({month, asOf} satisfies RecurringChangesQuery);
      return api.get<RecurringChanges>(`/recurring-series/changes?${params.toString()}`);
    },
    refetchInterval: HOME_REFRESH_INTERVAL_MS,
    staleTime: HOME_REFRESH_INTERVAL_MS,
    refetchOnReconnect: 'always',
  });
  return {changes: data?.changes, isError, error, refetch};
}
