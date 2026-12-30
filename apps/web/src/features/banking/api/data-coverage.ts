import {type QueryClient, queryOptions} from '@tanstack/react-query';
import type {DataCoverage, HomeReadQuery} from '@wisp/contracts';

import {api} from '@/utils/api';

import {dashboardQueryKeys} from './aggregate-query-keys';
import {lastAnswer} from './last-answer';

export const dataCoverageQueryOptions = (asOf: string) =>
  queryOptions({
    queryKey: dashboardQueryKeys.coverage(asOf),
    queryFn: () =>
      api.get<DataCoverage>(
        `/bank-connections/coverage?${new URLSearchParams({asOf} satisfies HomeReadQuery)}`,
      ),
  });

export const lastCoverage = (queryClient: QueryClient) =>
  lastAnswer<DataCoverage>(queryClient, dashboardQueryKeys.coverageRoot);
