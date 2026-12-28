import type {BankTransaction} from '@wisp/contracts';

import {useActiveBankAccounts} from '@/features/banking/api/use-active-bank-accounts';
import {useLocalDate} from '@/hooks/use-local-date';
import {dayLabelSeenFrom} from '@/utils/day-labels';

export function useWhenAndWhere() {
  const today = useLocalDate();
  const {accountNameOf} = useActiveBankAccounts();
  return (payment: BankTransaction) =>
    [payment.date && dayLabelSeenFrom(payment.date, today), accountNameOf(payment)]
      .filter(Boolean)
      .join(' · ');
}
