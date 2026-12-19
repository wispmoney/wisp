import type {BankTransaction} from '@wisp/contracts';
import {endOfMonth, format, parseISO, startOfMonth} from 'date-fns';

import {useGetBankTransactionBreakdown} from '@/features/dashboard/api/use-get-bank-transaction-breakdown';
import {useLocalDate} from '@/hooks/use-local-date';

export function useMonthSpending(transaction: BankTransaction | undefined, enabled: boolean) {
  const today = useLocalDate();
  const month = parseISO(transaction?.date ?? today);
  const from = format(startOfMonth(month), 'yyyy-MM-dd');
  const end = format(endOfMonth(month), 'yyyy-MM-dd');
  const query = useGetBankTransactionBreakdown(
    'month',
    'category',
    from,
    end < today ? end : today,
    today,
    enabled && transaction !== undefined,
  );
  return {...query, month, from, end};
}
