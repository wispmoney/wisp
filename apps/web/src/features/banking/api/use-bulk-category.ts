import {useMutation} from '@tanstack/react-query';
import type {
  BankTransactionBulkCategoryPreview,
  BankTransactionBulkCategoryPreviewRequest,
  BankTransactionBulkCategoryResult,
  BankTransactionBulkCategoryUpdate,
} from '@wisp/contracts';

import {HttpError, api} from '@/utils/api';

import {invalidateBankDerivedData} from './invalidate-bank-derived-data';
import {useBulkCorrection} from './use-correction-attempt';

export const usePreviewBulkCategory = () => {
  const {mutate, isPending} = useMutation<
    BankTransactionBulkCategoryPreview,
    HttpError,
    BankTransactionBulkCategoryPreviewRequest
  >({
    mutationFn: (body) =>
      api.post<BankTransactionBulkCategoryPreview>(
        '/bank-transactions/bulk-category/preview',
        body,
      ),
  });
  return {previewBulkCategory: mutate, isPending};
};

export const useUpdateBulkCategory = () =>
  useBulkCorrection<BankTransactionBulkCategoryUpdate, BankTransactionBulkCategoryResult>({
    path: '/bank-transactions/bulk-category',
    kind: 'category',
    ids: ({scope, transactionIds}) => (scope === 'SELECTED' && transactionIds) || 'any',
    refresh: invalidateBankDerivedData,
  });
