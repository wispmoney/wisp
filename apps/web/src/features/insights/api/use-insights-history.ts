import {useGetBankTransactionBreakdown} from '@/features/dashboard/api/use-get-bank-transaction-breakdown';
import {useOverview} from '@/features/dashboard/api/use-overview';
import {historyFrom} from '@/features/dashboard/utils/overview';
import {useFiguresCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';

/**
 * The whole history a category's page cuts each period from, as of the local date `today`: {@link useOverview} and
 * spending by category, by month. Read once, so switching the period asks for nothing new.
 */
export function useInsightsHistory(today: string) {
  const history = useOverview(today);
  const {breakdown, isError, error, refetch} = useGetBankTransactionBreakdown(
    'month',
    'category',
    historyFrom(today),
    today,
    today,
  );
  const accepted = useFiguresCurrencyAccepted();
  const currency = history.overview?.currency;
  // A breakdown read on the other side of a currency change than the history waits for its refetch.
  const categories =
    history.overview &&
    breakdown &&
    breakdown.baseCurrency === currency &&
    (history.overview.months.length === 0 || accepted(currency))
      ? breakdown.periods
      : null;
  return {
    ...history,
    categories,
    categoriesError: !categories && isError ? error : undefined,
    refetchCategories: refetch,
  };
}
