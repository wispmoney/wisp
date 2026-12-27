import {queryOptions, useQuery} from '@tanstack/react-query';
import type {BANK_TRANSACTION_PAGE_SIZE_OPTIONS, BankTransactionsResponse} from '@wisp/contracts';

import {dashboardQueryKeys} from '@/features/banking/api/aggregate-query-keys';
import {appendBankTransactionFilterParams} from '@/features/banking/api/bank-transaction-filter-params';
import {FRESHNESS, HOME_REFRESH_INTERVAL_MS} from '@/features/banking/api/refresh-interval';
import {useTransactionPages} from '@/features/banking/api/use-transaction-pages';
import type {BankTransactionFilterParams} from '@/features/banking/types/bank-transaction';
import {ROWS_AT_ONCE} from '@/hooks/use-grown-list';
import {type Failure, useHeldFailure} from '@/hooks/use-held-failure';
import {api} from '@/utils/api';

const paramsOf = (filters: BankTransactionFilterParams) =>
  appendBankTransactionFilterParams(new URLSearchParams(), filters);

export const useCategoryTransactions = (filters: BankTransactionFilterParams) =>
  useTransactionPages(dashboardQueryKeys.categoryTransactions(filters), paramsOf(filters), {
    refetchInterval: HOME_REFRESH_INTERVAL_MS,
    staleTime: HOME_REFRESH_INTERVAL_MS,
    pageSize: ROWS_AT_ONCE,
  });

const FEWEST_ROWS = 5 satisfies (typeof BANK_TRANSACTION_PAGE_SIZE_OPTIONS)[number];

const uncountedQuery = (filters: BankTransactionFilterParams) =>
  queryOptions({
    queryKey: dashboardQueryKeys.uncountedInCategory(filters),
    queryFn: () => {
      const params = paramsOf(filters);
      params.set('pagination[pageSize]', String(FEWEST_ROWS));
      return api.get<BankTransactionsResponse>(`/bank-transactions?${params}`);
    },
    ...FRESHNESS,
  });

export type Uncounted = {count: number | undefined; failure: Failure | undefined};

export function useUncountedInCategory(
  filters: BankTransactionFilterParams,
  enabled: boolean,
): Uncounted {
  const query = useQuery({...uncountedQuery({...filters, baseAmount: 'MISSING'}), enabled});
  const failure = useHeldFailure(query);
  return enabled ? {count: query.data?.total, failure} : {count: 0, failure: undefined};
}
