import {queryOptions, skipToken, useQuery} from '@tanstack/react-query';
import type {
  BankTransactionBulkCategoryPreview,
  BankTransactionBulkCategoryPreviewRequest,
} from '@wisp/contracts';

import {bankQueryKeys} from '@/features/banking/api/query-keys';
import {api} from '@/utils/api';

const bulkCategoryPreview = (
  request: BankTransactionBulkCategoryPreviewRequest | null,
  listed: number,
) =>
  queryOptions({
    queryKey: [...bankQueryKeys.bulkCategoryPreview, request, listed],
    queryFn: request
      ? () =>
          api.post<BankTransactionBulkCategoryPreview>(
            '/bank-transactions/bulk-category/preview',
            request,
            {quiet: true},
          )
      : skipToken,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

export const useBulkCategoryPreview = (
  request: BankTransactionBulkCategoryPreviewRequest | null,
  listed: number,
) => useQuery(bulkCategoryPreview(request, listed));
