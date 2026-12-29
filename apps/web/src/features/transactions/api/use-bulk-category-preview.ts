import {queryOptions, useQuery} from '@tanstack/react-query';
import type {
  BankTransactionBulkCategoryPreview,
  BankTransactionBulkCategoryPreviewRequest,
} from '@wisp/contracts';

import {bankQueryKeys} from '@/features/banking/api/query-keys';
import {api} from '@/utils/api';

const bulkCategoryPreviewQueryOptions = (
  request: BankTransactionBulkCategoryPreviewRequest | null,
  listed: number,
) =>
  queryOptions({
    queryKey: [...bankQueryKeys.bulkCategoryPreview, request, listed],
    queryFn: () =>
      api.post<BankTransactionBulkCategoryPreview>(
        '/bank-transactions/bulk-category/preview',
        request!,
        {quiet: true},
      ),
    enabled: request !== null,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

export const useBulkCategoryPreview = (
  ...asked: Parameters<typeof bulkCategoryPreviewQueryOptions>
) => useQuery(bulkCategoryPreviewQueryOptions(...asked));
