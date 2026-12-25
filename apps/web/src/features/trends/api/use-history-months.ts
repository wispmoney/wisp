import {useGetBankTransactionCashFlow} from '@/features/banking/api/use-get-bank-transaction-cash-flow';
import {historyFrom} from '@/utils/history';

import {useFiguresAccepted} from './use-figures-accepted';

export function useHistoryMonths(today: string) {
  const {cashFlow, isError, error, refetch} = useGetBankTransactionCashFlow(
    'month',
    historyFrom(today),
    today,
    today,
  );
  const accepted = useFiguresAccepted();
  const periods = cashFlow?.periods ?? [];
  const first = periods.findIndex((period) => period.spending !== null);
  const months = first < 0 ? [] : periods.slice(first).map(({start}) => start.slice(0, 7));
  const history =
    cashFlow &&
    accepted({
      hasData: months.length > 0,
      currency: cashFlow.baseCurrency,
      hasAmounts: months.length > 0,
    })
      ? {currency: cashFlow.baseCurrency, months}
      : undefined;
  return {history, isError: !history && isError, error, refetch};
}
