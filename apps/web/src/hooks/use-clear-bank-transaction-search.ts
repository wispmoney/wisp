import {useNavigate} from '@tanstack/react-router';

import type {BankTransactionSearchParams} from '@/features/banking/types/bank-transaction';

export function useClearBankTransactionSearch() {
  const navigate = useNavigate({from: '/transactions/'});
  return (...keys: readonly (keyof BankTransactionSearchParams)[]) =>
    void navigate({
      search: (prev) => ({...prev, ...Object.fromEntries(keys.map((key) => [key, undefined]))}),
    });
}
