import type {BankTransaction} from '@wisp/contracts';
import {endOfMonth, format, parseISO, startOfMonth} from 'date-fns';

import {useGetBankTransactionBreakdown} from '@/features/dashboard/api/use-get-bank-transaction-breakdown';
import {useLocalDate} from '@/hooks/use-local-date';

export function useMonthSpending(transaction: BankTransaction | undefined, enabled: boolean) {
  const today = useLocalDate();
  const month = parseISO(transaction?.date ?? today);
  const from = format(startOfMonth(month), 'yyyy-MM-dd');
  const end = format(endOfMonth(month), 'yyyy-MM-dd');
  const through = end < today ? end : today;
  const query = useGetBankTransactionBreakdown(
    'month',
    'category',
    from,
    through,
    today,
    enabled && transaction !== undefined && from <= today,
  );
  const covers = (date: string | null) => date !== null && date >= from && date <= through;
  return {...query, month, from, covers};
}
