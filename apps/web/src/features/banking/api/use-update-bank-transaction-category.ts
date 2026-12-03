import {useMutation, useQueryClient} from '@tanstack/react-query';
import {
  BANK_TRANSACTION_UNCATEGORIZED,
  BankTransaction,
  BankTransactionCategory,
} from '@wisp/contracts';
import {toast} from 'sonner';

import {HttpError, api, wasToasted} from '@/utils/api';

import {BankTransactionFilterParams} from '../types/bank-transaction';
import {isToCheck} from '../utils/formatters';
import {invalidateBankDerivedData} from './invalidate-bank-derived-data';
import {replaceListedTransaction} from './listed-transactions';
import {bankQueryKeys} from './query-keys';

type UpdateBankTransactionCategoryInput = {
  id: BankTransaction['id'];
  category: BankTransactionCategory;
  /** The owner's other rows from the preview that change too; omitted changes only this row. */
  applyToTransactionIds?: BankTransaction['id'][];
};

export const useUpdateBankTransactionCategory = () => {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending} = useMutation<
    BankTransaction,
    HttpError,
    UpdateBankTransactionCategoryInput
  >({
    mutationFn: async ({id, category, applyToTransactionIds}) => {
      return await api.patch<BankTransaction>(`/bank-transactions/${id}/category`, {
        category,
        applyToTransactionIds,
      });
    },
    onSuccess: async (updatedTransaction, {id}) => {
      queryClient.setQueryData(bankQueryKeys.transaction(id), updatedTransaction);
      replaceListedTransaction(queryClient, updatedTransaction, (filters) =>
        matchesBankTransactionFilters(updatedTransaction, filters),
      );
      // The API also changes the rows the owner selected from the same merchant, so refetch every
      // list and every other cached detail, not just the corrected row.
      await invalidateBankDerivedData(queryClient, {exceptTransactionId: id});
    },
  });

  /** `inline`: the caller shows the failure on the surface it stays open on, so it is not toasted here. */
  const updateBankTransactionCategory = async (
    input: UpdateBankTransactionCategoryInput,
    {inline = false}: {inline?: boolean} = {},
  ) => {
    // The select and its status line show progress and the saved category; only failures toast.
    try {
      return await mutateAsync(input);
    } catch (error) {
      if (!inline && !wasToasted(error)) {
        toast.error("Couldn't save the transaction category. Try again.");
      }
      throw error;
    }
  };

  return {updateBankTransactionCategory, isPending};
};

function matchesBankTransactionFilters(
  transaction: BankTransaction,
  filters: BankTransactionFilterParams | undefined,
) {
  // A row picked a category for leaves To check at once.
  if (filters?.needsAttention && !isToCheck(transaction)) return false;
  const categories = filters?.categories;
  if (
    categories &&
    categories.length > 0 &&
    !categories.some((category) => {
      if (category === BANK_TRANSACTION_UNCATEGORIZED) {
        return transaction.category === null;
      }
      return transaction.category === category;
    })
  ) {
    return false;
  }

  const categorySources = filters?.categorySources;
  return (
    !categorySources ||
    categorySources.length === 0 ||
    categorySources.includes(transaction.categorySource as (typeof categorySources)[number])
  );
}
