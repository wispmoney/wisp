import {queryOptions, useQuery} from '@tanstack/react-query';
import type {BankTransaction, ScopedBankTransactionBreakdown} from '@wisp/contracts';

import {dashboardQueryKeys} from '@/features/banking/api/aggregate-query-keys';
import {FRESHNESS} from '@/features/banking/api/refresh-interval';
import {type ReportChoice, readScoped} from '@/features/banking/api/report-scope';
import {datedInSentence, shownPeriod} from '@/features/banking/utils/shown-period';
import {useLocalDate} from '@/hooks/use-local-date';
import {useMonthStartDay} from '@/hooks/use-month-start-day';

const monthCategoriesQuery = (asOf: string, choice: ReportChoice) =>
  queryOptions({
    queryKey: dashboardQueryKeys.scopedCategories(asOf, choice),
    queryFn: ({client}) =>
      readScoped<ScopedBankTransactionBreakdown>(
        client,
        '/bank-transactions/breakdown',
        asOf,
        choice,
        {interval: 'month', by: 'category'},
      ),
    ...FRESHNESS,
  });

export function useMonthSpending(transaction: BankTransaction) {
  const today = useLocalDate();
  const startDay = useMonthStartDay();
  const month = shownPeriod({period: transaction.date ?? today}, {today, startDay});
  const {start: from, end} = month;
  const {data, isPending, isError, isPaused, isFetching, isFetchedAfterMount, refetch} = useQuery(
    monthCategoriesQuery(today, {accounts: undefined, period: month.query}),
  );
  const countedThrough = data ? data.scope.through : end;
  const covers = (date: string | null) =>
    date !== null && countedThrough !== null && date >= from && date <= countedThrough;
  const inAnotherMonth = (date: string | null) => date !== null && (date < from || date > end);
  const unconfirmed = isPending || isError || !isFetchedAfterMount;
  const loading = isFetching && unconfirmed;
  const failed = !loading && (isError || (isPaused && unconfirmed) || !data?.baseCurrency);
  return {
    breakdown: loading || failed ? undefined : data,
    failed,
    refetch,
    name: month.name,
    inPeriod: datedInSentence(month, today),
    from,
    covers,
    inAnotherMonth,
  };
}
