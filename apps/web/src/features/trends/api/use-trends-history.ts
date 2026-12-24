import {useGetBankTransactionBreakdown} from '@/features/dashboard/api/use-get-bank-transaction-breakdown';
import {historyFrom} from '@/features/dashboard/utils/history';
import {useSettledCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';

import {useHistoryMonths} from './use-history-months';

export function useInsightsHistory(today: string, to = today) {
  const {history, ...read} = useHistoryMonths(today);
  const {breakdown, isError, error, refetch} = useGetBankTransactionBreakdown(
    'month',
    'category',
    historyFrom(today),
    to,
    today,
  );
  const accepted = useSettledCurrencyAccepted();
  const categories =
    history &&
    breakdown &&
    breakdown.baseCurrency === history.currency &&
    (history.months.length === 0 || accepted(history.currency))
      ? breakdown.periods
      : null;
  return {
    ...read,
    history,
    categories,
    categoriesError: !categories && isError ? error : undefined,
    refetchCategories: refetch,
  };
}
