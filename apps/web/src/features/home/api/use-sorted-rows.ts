import {queryOptions, useQueries} from '@tanstack/react-query';
import {BANK_TRANSACTION_UNCATEGORIZED, type BankTransactionTotals} from '@wisp/contracts';

import {dashboardQueryKeys} from '@/features/banking/api/aggregate-query-keys';
import {appendBankTransactionFilterParams} from '@/features/banking/api/bank-transaction-filter-params';
import type {BankTransactionFilterParams} from '@/features/banking/types/bank-transaction';
import {api} from '@/utils/api';

const countOf = async (importId: string, filters: BankTransactionFilterParams) => {
  const params = new URLSearchParams({'filter[bankImportId]': importId});
  appendBankTransactionFilterParams(params, {categorySources: ['AI', 'HISTORY'], ...filters});
  return (await api.get<BankTransactionTotals>(`/bank-transactions/totals?${params}`)).count;
};

const sortedRowsQueryOptions = (importId: string) =>
  queryOptions({
    queryKey: dashboardQueryKeys.sortedRows(importId),
    queryFn: async () => {
      const [handled, unplaced] = await Promise.all([
        countOf(importId, {}),
        countOf(importId, {categories: [BANK_TRANSACTION_UNCATEGORIZED]}),
      ]);
      return handled - unplaced;
    },
    staleTime: 0,
  });

export const useSortedRows = (importIds: readonly string[], enabled: boolean) =>
  useQueries({
    queries: importIds.map((importId) => ({...sortedRowsQueryOptions(importId), enabled})),
    combine: (reads) =>
      reads.reduce<number | undefined>(
        (sum, {data}) => (sum === undefined || data === undefined ? undefined : sum + data),
        0,
      ),
  });
