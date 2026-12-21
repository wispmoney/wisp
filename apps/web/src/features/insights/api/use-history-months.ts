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
  const periods = cashFlow?.periods ?? [];
  const first = periods.findIndex((period) => period.spending !== null);
  const months = first < 0 ? [] : periods.slice(first).map(({start}) => start.slice(0, 7));
  const history =
    cashFlow && (months.length === 0 || accepted(cashFlow.baseCurrency))
      ? {currency: cashFlow.baseCurrency, months}
      : undefined;
  return {history, isError: !history && isError, error, refetch};
}
