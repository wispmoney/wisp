import {useGetBankTransactionBreakdown} from '@/features/banking/api/use-get-bank-transaction-breakdown';
import {historyFrom} from '@/utils/history';

import {useFiguresAccepted} from './use-figures-accepted';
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
  const accepted = useFiguresAccepted();
  const categories =
    history &&
    breakdown &&
    breakdown.baseCurrency === history.currency &&
    accepted({
      hasData: history.months.length > 0,
      currency: history.currency,
      hasAmounts: history.months.length > 0,
    })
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
