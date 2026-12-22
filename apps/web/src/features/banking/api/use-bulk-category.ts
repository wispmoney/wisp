import {useMutation, useQueryClient} from '@tanstack/react-query';
import type {
  BankTransactionBulkCategoryPreview,
  BankTransactionBulkCategoryPreviewRequest,
  BankTransactionBulkCategoryResult,
  BankTransactionBulkCategoryUpdate,
} from '@wisp/contracts';

import {HttpError, api} from '@/utils/api';

import {invalidateBankDerivedData} from './invalidate-bank-derived-data';
import {writeTransactions} from './transaction-writes';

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

export const useUpdateBulkCategory = () => {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending} = useMutation<
    BankTransactionBulkCategoryResult,
    HttpError,
    BankTransactionBulkCategoryUpdate
  >({
    mutationFn: (body) =>
      writeTransactions(queryClient, {
        kind: 'category',
        ids: (body.scope === 'SELECTED' && body.transactionIds) || 'any',
        send: () =>
          api.patch<BankTransactionBulkCategoryResult>('/bank-transactions/bulk-category', body),
      }),
    onSuccess: () => invalidateBankDerivedData(queryClient),
  });
  return {updateBulkCategory: mutateAsync, isPending};
};
