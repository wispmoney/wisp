import {useGetBankTransactionCashFlow} from '@/features/dashboard/api/use-get-bank-transaction-cash-flow';
import {historyFrom} from '@/features/dashboard/utils/history';
import {useSettledCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';

/**
 * The months (`YYYY-MM`) of the owner's history up to `today`, oldest first, and the currency it is in. Read from the
 * cash flow, as the balance has no history for an account imported without one.
 */
export function useHistoryMonths(today: string) {
  const {cashFlow, isError, error, refetch} = useGetBankTransactionCashFlow(
    'month',
    historyFrom(today),
    today,
    today,
  );
  const accepted = useSettledCurrencyAccepted();
  // An empty history has no figures to mislabel, so it shows as it is (importing, or none yet).
  const history =
    cashFlow && (cashFlow.periods.length === 0 || accepted(cashFlow.baseCurrency))
      ? {
          currency: cashFlow.baseCurrency,
          months: cashFlow.periods.map(({start}) => start.slice(0, 7)),
        }
      : undefined;
  return {history, isError: !history && isError, error, refetch};
}
