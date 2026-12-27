import {useMutation, useQueryClient} from '@tanstack/react-query';
import type {BankTransaction} from '@wisp/contracts';

import {wasToasted} from '@/utils/api';

import {invalidateBankDerivedData} from './invalidate-bank-derived-data';
import {
  type CategoryCorrection,
  correctedIds,
  sendCategoryCorrection,
} from './send-category-correction';
import {writeTransactions} from './transaction-writes';
import {
  type CorrectionAttempt,
  toastSaveFailure,
  useCorrectionAttempt,
} from './use-correction-attempt';

type CategoryChange = CategoryCorrection & {id: BankTransaction['id']};

export const useUpdateBankTransactionCategory = () => {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending} = useMutation<
    BankTransaction,
    Error,
    CorrectionAttempt<CategoryChange>
  >({
    meta: {savesChange: true},
    mutationFn: async (attempt) => {
      const {transaction} = await writeTransactions(queryClient, {
        kind: 'category',
        ids: correctedIds(attempt.id, attempt),
        send: () => sendCategoryCorrection(attempt.id, attempt),
        stored: (saved) => saved.transaction,
      });
      return transaction;
    },
    onSuccess: (_, {id}) => invalidateBankDerivedData(queryClient, {exceptTransactionId: id}),
  });
  const {save, end, unconfirmed} = useCorrectionAttempt(mutateAsync);

  const updateBankTransactionCategory = async (change: CategoryChange) => {
    try {
      return await save(change);
    } catch (error) {
      if (!wasToasted(error))
        toastSaveFailure(error, "Couldn't save the transaction category. Try again.");
      throw error;
    }
  };

  return {updateBankTransactionCategory, endAttempt: end, unconfirmed, isPending};
};
