import type {BankTransaction} from '@wisp/contracts';

import {useActiveBankAccounts} from '@/features/banking/api/use-active-bank-accounts';
import {useLocalDate} from '@/hooks/use-local-date';

import {shortDate} from '../utils/lines';

export function useWhenAndWhere() {
  const today = useLocalDate();
  const {accountNameOf} = useActiveBankAccounts();
  return (payment: BankTransaction) =>
    [
      shortDate(payment.date, payment.date?.slice(0, 4) !== today.slice(0, 4)),
      accountNameOf(payment),
    ]
      .filter(Boolean)
      .join(' · ');
}
