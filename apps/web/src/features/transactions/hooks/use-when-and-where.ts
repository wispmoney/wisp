import type {BankTransaction} from '@wisp/contracts';

import {useActiveBankAccounts} from '@/features/banking/api/use-active-bank-accounts';
import {useLocalDate} from '@/hooks/use-local-date';
import {dayLabelSeenFrom} from '@/utils/day-labels';
import {dotted} from '@/utils/dotted';

export function useWhenAndWhere() {
  const today = useLocalDate();
  const {accountNameOf} = useActiveBankAccounts();
  return (payment: BankTransaction) =>
    dotted([payment.date && dayLabelSeenFrom(payment.date, today), accountNameOf(payment)]);
}
