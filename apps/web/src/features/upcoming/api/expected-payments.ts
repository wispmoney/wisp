import {queryOptions} from '@tanstack/react-query';
import type {RecurringExpectedQuery, ScopedRecurringExpectedPayments} from '@wisp/contracts';

import {recurringQueryKeys} from '@/features/banking/api/recurring-query-keys';
import {api} from '@/utils/api';

export const expectedPaymentsQueryOptions = ({asOf, from, to}: RecurringExpectedQuery) =>
  queryOptions({
    queryKey: recurringQueryKeys.expected(asOf, from, to),
    queryFn: () =>
      api.get<ScopedRecurringExpectedPayments>(
        `/recurring-series/expected?${new URLSearchParams({asOf, from, to} satisfies RecurringExpectedQuery)}`,
      ),
    refetchOnReconnect: 'always',
  });
