import {useMutation, useQueryClient} from '@tanstack/react-query';
import type {
  BankTransaction,
  BankTransactionCategory,
  BankTransactionCategoryUpdate,
} from '@wisp/contracts';
import {toast} from 'sonner';

import {HttpError, api, wasToasted} from '@/utils/api';

import {invalidateBankDerivedData} from './invalidate-bank-derived-data';
import {writeTransactions} from './transaction-writes';

type UpdateBankTransactionCategoryInput = {
  id: BankTransaction['id'];
  category: BankTransactionCategory;
  applyToTransactionIds?: BankTransaction['id'][];
};

export const useUpdateBankTransactionCategory = () => {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending} = useMutation<
    BankTransaction,
    HttpError,
    UpdateBankTransactionCategoryInput
  >({
    mutationFn: ({id, category, applyToTransactionIds}) =>
      writeTransactions(queryClient, {
        kind: 'category',
        ids: [id, ...(applyToTransactionIds ?? [])],
        send: () =>
          api.patch<BankTransaction>(`/bank-transactions/${id}/category`, {
            category,
            applyToTransactionIds,
          } satisfies BankTransactionCategoryUpdate),
        stored: (updated) => updated,
      }),
    onSuccess: (_, {id}) => invalidateBankDerivedData(queryClient, {exceptTransactionId: id}),
  });

  const updateBankTransactionCategory = async (input: UpdateBankTransactionCategoryInput) => {
    try {
      return await mutateAsync(input);
    } catch (error) {
      if (!wasToasted(error)) {
        toast.error("Couldn't save the transaction category. Try again.");
      }
      throw error;
    }
  };

  return {updateBankTransactionCategory, isPending};
};
