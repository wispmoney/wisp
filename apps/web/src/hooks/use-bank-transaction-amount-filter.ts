import {useNavigate} from '@tanstack/react-router';

import type {BankTransactionFilterParams} from '@/features/banking/types/bank-transaction';
import {type AmountRange, amountPresetOf} from '@/features/banking/utils/amount-filter';

export function useBankTransactionAmountFilter(filters: BankTransactionFilterParams) {
  const navigate = useNavigate({from: '/transactions/'});
  const range: AmountRange = filters.amount ?? {};
  const apply = (next: AmountRange) =>
    void navigate({
      search: (prev) => ({
        ...prev,
        amount: next.min === undefined && next.max === undefined ? undefined : next,
      }),
    });
  return {range, preset: amountPresetOf(range), apply};
}
