import {useNavigate} from '@tanstack/react-router';

import type {BankTransactionFilterParams} from '@/features/banking/types/bank-transaction';

export function useBankTransactionMerchantFilter(filters: BankTransactionFilterParams) {
  const navigate = useNavigate({from: '/transactions/'});
  const toggle = (id: string) =>
    void navigate({
      search: (prev) => ({...prev, merchantGroup: filters.merchantGroup === id ? undefined : id}),
    });
  return {isOn: (id: string) => filters.merchantGroup === id, toggle};
}
