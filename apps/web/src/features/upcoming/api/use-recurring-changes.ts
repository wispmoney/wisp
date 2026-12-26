import {queryOptions, useQuery} from '@tanstack/react-query';
import type {RecurringChanges, RecurringChangesQuery} from '@wisp/contracts';

import {recurringQueryKeys} from '@/features/banking/api/recurring-query-keys';
import {api} from '@/utils/api';

const changesQueryOptions = (query: RecurringChangesQuery) =>
  queryOptions({
    queryKey: recurringQueryKeys.monthChanges(query.asOf, query.month),
    queryFn: () =>
      api.get<RecurringChanges>(`/recurring-series/changes?${new URLSearchParams(query)}`),
    refetchOnReconnect: 'always',
  });

export const useRecurringChanges = (month: string, asOf: string) =>
  useQuery(changesQueryOptions({month, asOf}));
