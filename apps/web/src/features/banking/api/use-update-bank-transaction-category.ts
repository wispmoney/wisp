import {useMutation, useQueryClient} from '@tanstack/react-query';
import type {BankTransaction} from '@wisp/contracts';
import {toast} from 'sonner';

import {wasToasted} from '@/utils/api';

import {invalidateBankDerivedData} from './invalidate-bank-derived-data';
import {
  type CategoryCorrection,
  correctedIds,
  sendCategoryCorrection,
} from './send-category-correction';
import {saveFailure, writeTransactions} from './transaction-writes';

type UpdateBankTransactionCategoryInput = CategoryCorrection & {id: BankTransaction['id']};

export const useUpdateBankTransactionCategory = () => {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending} = useMutation<
    BankTransaction,
    Error,
    UpdateBankTransactionCategoryInput
  >({
    mutationFn: async ({id, ...correction}) => {
      const {transaction} = await writeTransactions(queryClient, {
        kind: 'category',
        ids: correctedIds(id, correction),
        send: () => sendCategoryCorrection(queryClient, id, correction),
        stored: (saved) => saved.transaction,
      });
      return transaction;
    },
    onSuccess: (_, {id}) => invalidateBankDerivedData(queryClient, {exceptTransactionId: id}),
  });

  const updateBankTransactionCategory = async (input: UpdateBankTransactionCategoryInput) => {
    try {
      return await mutateAsync(input);
    } catch (error) {
      if (!wasToasted(error)) {
        toast.error(saveFailure(error, "Couldn't save the transaction category. Try again."));
      }
      throw error;
    }
  };

  return {updateBankTransactionCategory, isPending};
};
