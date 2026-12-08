import {useNavigate} from '@tanstack/react-router';

import type {BankTransactionFilterParams} from '@/features/banking/types/bank-transaction';
import type {StatusFilterKey} from '@/features/banking/utils/transaction-filter-list';

/** A row is to check or waiting, never both, so choosing one status drops the other. */
export function useBankTransactionStatusFilter(filters: BankTransactionFilterParams) {
  const navigate = useNavigate({from: '/transactions/'});
  const toggle = (key: StatusFilterKey) =>
    void navigate({
      search: (prev) => ({
        ...prev,
        needsAttention: undefined,
        waiting: undefined,
        [key]: filters[key] ? undefined : true,
      }),
    });
  return {isOn: (key: StatusFilterKey) => Boolean(filters[key]), toggle};
}
