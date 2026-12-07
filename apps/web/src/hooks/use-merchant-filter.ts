import {useNavigate} from '@tanstack/react-router';

import type {BankTransactionFilterParams} from '@/features/banking/types/bank-transaction';

/** One merchant at a time: choosing another replaces it, choosing it again drops it. */
export function useMerchantFilter(filters: BankTransactionFilterParams) {
  const navigate = useNavigate({from: '/transactions/'});
  const toggle = (id: string) =>
    void navigate({
      search: (prev) => ({...prev, merchantGroup: filters.merchantGroup === id ? undefined : id}),
    });
  return {isOn: (id: string) => filters.merchantGroup === id, toggle};
}
