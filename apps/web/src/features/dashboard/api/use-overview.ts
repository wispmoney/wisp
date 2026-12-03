import {useMemo} from 'react';

import {shownFailure} from '@/components/shared/load-failure';
import {useFiguresCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';

import {buildOverview, historyFrom} from '../utils/overview';
import {useGetBankBalanceTrend} from './use-get-bank-balance-trend';
import {useGetBankTransactionCashFlow} from './use-get-bank-transaction-cash-flow';

/**
 * Requested only while `enabled`; a disabled caller still reads what is cached. `isPlaceholderData` while either
 * read still shows the history as of an earlier day (kept after midnight until today's arrives).
 */
export function useOverview(today: string, {enabled = true}: {enabled?: boolean} = {}) {
  const from = historyFrom(today);
  const trend = useGetBankBalanceTrend('month', from, today, today, {enabled});
  const flow = useGetBankTransactionCashFlow('month', from, today, today, {enabled});
  const accepted = useFiguresCurrencyAccepted();
  // Only in the reporting currency: responses read on either side of a currency change, or during its conversion,
  // are not shown or added together.
  // An empty history has no figures to mislabel, so it shows as it is (importing, or none yet).
  const shown =
    trend.balanceTrend &&
    flow.cashFlow &&
    trend.balanceTrend.baseCurrency === flow.cashFlow.baseCurrency &&
    ((trend.balanceTrend.periods.length === 0 && flow.cashFlow.periods.length === 0) ||
      accepted(trend.balanceTrend.baseCurrency));

  const overview = useMemo(
    () =>
      shown && trend.balanceTrend && flow.cashFlow
        ? buildOverview({today, trend: trend.balanceTrend, flow: flow.cashFlow})
        : null,
    [shown, today, trend.balanceTrend, flow.cashFlow],
  );
  return {
    overview,
    isPlaceholderData: trend.isPlaceholderData || flow.isPlaceholderData,
    ...settled([trend, flow], overview),
  };
}

function settled(
  queries: {isError: boolean; error: unknown; refetch: () => Promise<unknown>}[],
  result: object | null,
) {
  return {
    isError: !result && queries.some((query) => query.isError),
    error: shownFailure(queries.filter((query) => query.isError).map((query) => query.error)),
    refetch: () =>
      Promise.all(queries.filter((query) => query.isError).map((query) => query.refetch())),
  };
}
