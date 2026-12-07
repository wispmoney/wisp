import {useNavigate} from '@tanstack/react-router';

import type {BankTransactionFilterParams} from '@/features/banking/types/bank-transaction';
import type {STATUS_FILTER_OPTIONS} from '@/features/banking/utils/transaction-filter-list';

type StatusKey = (typeof STATUS_FILTER_OPTIONS)[number]['key'];

/** A row is to check or waiting, never both, so choosing one status drops the other. */
export function useStatusFilter(filters: BankTransactionFilterParams) {
  const navigate = useNavigate({from: '/transactions/'});
  const toggle = (key: StatusKey) =>
    void navigate({
      search: (prev) => ({
        ...prev,
        needsAttention: undefined,
        waiting: undefined,
        [key]: filters[key] ? undefined : true,
      }),
    });
  return {isOn: (key: StatusKey) => Boolean(filters[key]), toggle};
}
