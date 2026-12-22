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
import {writeTransactions} from './transaction-writes';
import {type CorrectionAttempt, saveFailure, useCorrectionAttempt} from './use-correction-attempt';

type CategoryChange = CategoryCorrection & {id: BankTransaction['id']};

async function reportFailure<Answer>(sent: Promise<Answer>) {
  try {
    return await sent;
  } catch (error) {
    if (!wasToasted(error))
      toast.error(saveFailure(error, "Couldn't save the transaction category. Try again."));
    throw error;
  }
}

export const useUpdateBankTransactionCategory = () => {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending} = useMutation<
    BankTransaction,
    Error,
    CorrectionAttempt<CategoryChange>
  >({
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
  const {unconfirmed, start, repeat, end} = useCorrectionAttempt(mutateAsync);

  return {
    updateBankTransactionCategory: (change: CategoryChange) => reportFailure(start(change)),
    repeatUpdate: (attempt: CorrectionAttempt<CategoryChange>) => reportFailure(repeat(attempt)),
    endAttempt: end,
    unconfirmed,
    isPending,
  };
};
