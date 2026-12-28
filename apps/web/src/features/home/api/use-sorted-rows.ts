import {queryOptions, useQueries} from '@tanstack/react-query';
import {BANK_TRANSACTION_CATEGORIES, type BankTransactionTotals} from '@wisp/contracts';

import {dashboardQueryKeys} from '@/features/banking/api/aggregate-query-keys';
import {api} from '@/utils/api';

const SORTED = new URLSearchParams([
  ...['AI', 'HISTORY'].map((source) => ['filter[categorySources][]', source]),
  ...BANK_TRANSACTION_CATEGORIES.filter((category) => category !== 'NEEDS_REVIEW').map(
    (category) => ['filter[categories][]', category],
  ),
]);

const sortedRowsQueryOptions = (importId: string) =>
  queryOptions({
    queryKey: dashboardQueryKeys.sortedRows(importId),
    queryFn: () =>
      api.get<BankTransactionTotals>(
        `/bank-transactions/totals?filter[bankImportId]=${importId}&${SORTED}`,
      ),
    staleTime: 0,
  });

export const useSortedRows = (importIds: readonly string[], enabled: boolean) =>
  useQueries({
    queries: importIds.map((importId) => ({...sortedRowsQueryOptions(importId), enabled})),
    combine: (reads) =>
      reads.reduce<number | undefined>(
        (sum, {data}) => (sum === undefined || !data ? undefined : sum + data.count),
        0,
      ),
  });
