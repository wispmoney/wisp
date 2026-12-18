import {useMutation} from '@tanstack/react-query';
import {
  BankTransaction,
  BankTransactionCategory,
  BankTransactionCategoryImpact,
} from '@wisp/contracts';

import {api} from '@/utils/api';

type PreviewBankTransactionCategoryInput = {
  id: BankTransaction['id'];
  category: BankTransactionCategory;
};

export const useFreshBankTransactionCategoryPreview = () => {
  const {mutate, isPending} = useMutation<
    BankTransactionCategoryImpact,
    Error,
    PreviewBankTransactionCategoryInput
  >({
    mutationFn: ({id, category}) =>
      api.get<BankTransactionCategoryImpact>(
        `/bank-transactions/${id}/category-impact?${new URLSearchParams({category})}`,
      ),
  });

  return {previewBankTransactionCategory: mutate, isPending};
};
