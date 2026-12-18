import {useGetBankTransactionCashFlow} from '@/features/dashboard/api/use-get-bank-transaction-cash-flow';
import {historyFrom} from '@/features/dashboard/utils/history';
import {useSettledCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';

export function useHistoryMonths(today: string) {
  const {cashFlow, isError, error, refetch} = useGetBankTransactionCashFlow(
    'month',
    historyFrom(today),
    today,
    today,
  );
  const accepted = useSettledCurrencyAccepted();
  const history =
    cashFlow && (cashFlow.periods.length === 0 || accepted(cashFlow.baseCurrency))
      ? {
          currency: cashFlow.baseCurrency,
          months: cashFlow.periods.map(({start}) => start.slice(0, 7)),
        }
      : undefined;
  return {history, isError: !history && isError, error, refetch};
}
