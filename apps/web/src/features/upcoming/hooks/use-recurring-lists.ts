import {useQuery} from '@tanstack/react-query';
import {useMemo} from 'react';

import {usePageState} from '@/features/add-data/use-page-state';
import {dataCoverageQueryOptions} from '@/features/banking/api/data-coverage';
import {useAwaitedBanks} from '@/features/banking/api/use-awaited-banks';
import {useGetRecurringSeries} from '@/features/banking/api/use-get-recurring-series';
import {allSeries} from '@/features/banking/utils/hidden-series';
import {
  moneyFiguresReady,
  useCurrencyAnswer,
  useFiguresCurrencyAccepted,
  useReportingCurrency,
} from '@/features/reporting-currency/api/use-reporting-currency';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {useLocalDate} from '@/hooks/use-local-date';
import {useNow} from '@/hooks/use-now';

export function useRecurringLists() {
  const today = useLocalDate();
  const reporting = useReportingCurrency();
  const currency = useCurrencyAnswer();
  const now = useNow();
  const recalculating = usePageState({...currency, now, hasData: undefined}).is === 'recalculating';
  const isReady = recalculating || moneyFiguresReady(reporting);
  const read = useGetRecurringSeries(today, {enabled: isReady});
  const {data: lists} = read;
  const coverage = useQuery(dataCoverageQueryOptions(today));
  const awaited = useAwaitedBanks({today, coverage, scope: lists?.scope});
  const failure = useHeldFailure(read);
  const all = useMemo(() => (lists ? allSeries(lists) : []), [lists]);
  const accepted = useFiguresCurrencyAccepted();
  const areAccepted =
    lists !== undefined &&
    (all.length === 0 ||
      [lists.expenses, lists.income].every(({baseCurrency}) => accepted(baseCurrency)));
  return {
    today,
    currency,
    recalculating,
    isReady,
    lists,
    accepted: areAccepted ? lists : undefined,
    all,
    isSettled: lists !== undefined && read.isFetchedAfterMount && read.fetchStatus === 'idle',
    awaited,
    failure,
  };
}
