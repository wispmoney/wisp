import {useGetBankBalanceTrend} from '@/features/dashboard/api/use-get-bank-balance-trend';
import {historyFrom} from '@/features/dashboard/utils/history';
import {useFiguresCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';

/** The months (`YYYY-MM`) of the owner's history up to `today`, oldest first, and the currency it is in. */
export function useHistoryMonths(today: string) {
  const {balanceTrend, isError, error, refetch} = useGetBankBalanceTrend(
    'month',
    historyFrom(today),
    today,
    today,
  );
  const accepted = useFiguresCurrencyAccepted();
  // An empty history has no figures to mislabel, so it shows as it is (importing, or none yet).
  const history =
    balanceTrend && (balanceTrend.periods.length === 0 || accepted(balanceTrend.baseCurrency))
      ? {
          currency: balanceTrend.baseCurrency,
          months: balanceTrend.periods.map(({start}) => start.slice(0, 7)),
        }
      : undefined;
  return {history, isError: !history && isError, error, refetch};
}
