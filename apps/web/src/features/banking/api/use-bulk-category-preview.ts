import {useQuery} from '@tanstack/react-query';
import type {
  BankTransactionBulkCategoryPreview,
  BankTransactionBulkCategoryPreviewRequest,
} from '@wisp/contracts';

import {api} from '@/utils/api';

import {bankQueryKeys} from './query-keys';

export const useBulkCategoryPreview = (
  request: BankTransactionBulkCategoryPreviewRequest | null,
  listed: number,
) =>
  useQuery({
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
