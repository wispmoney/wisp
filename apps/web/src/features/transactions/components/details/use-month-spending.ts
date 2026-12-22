import {useQuery} from '@tanstack/react-query';
import type {BankTransaction} from '@wisp/contracts';
import {endOfMonth, format, parseISO, startOfMonth} from 'date-fns';

import {breakdownQueryOptions} from '@/features/dashboard/api/use-get-bank-transaction-breakdown';
import {useLocalDate} from '@/hooks/use-local-date';

export function useMonthSpending(transaction: BankTransaction) {
  const today = useLocalDate();
  const month = parseISO(transaction.date ?? today);
  const from = format(startOfMonth(month), 'yyyy-MM-dd');
  const end = format(endOfMonth(month), 'yyyy-MM-dd');
  const through = end < today ? end : today;
  const {data, isPending, isError, isPaused, isFetching, isFetchedAfterMount, refetch} = useQuery({
    ...breakdownQueryOptions('month', 'category', from, through, today),
    enabled: from <= today,
  });
  const countedThrough = data ? data.scope.through : through;
  const covers = (date: string | null) =>
    date !== null && countedThrough !== null && date >= from && date <= countedThrough;
  const unconfirmed = isPending || isError || !isFetchedAfterMount;
  const loading = isFetching && unconfirmed;
  const failed = !loading && (isError || (isPaused && unconfirmed) || !data?.baseCurrency);
  return {breakdown: loading || failed ? undefined : data, failed, refetch, month, from, covers};
}
