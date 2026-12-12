import {useMemo} from 'react';

import {useGetBankTransactionCashFlow} from '@/features/dashboard/api/use-get-bank-transaction-cash-flow';
import {historyFrom} from '@/features/dashboard/utils/overview';
import {useFiguresCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';

import {cashFlowHistory} from '../utils/cash-flow-months';

/** What came in and went out in every month, read once so that stepping through periods asks for nothing new. */
export function useCashFlowHistory(today: string) {
  const {cashFlow, isPlaceholderData, isError, error, refetch} = useGetBankTransactionCashFlow(
    'month',
    historyFrom(today),
    today,
    today,
  );
  const accepted = useFiguresCurrencyAccepted();
  const shown =
    cashFlow &&
    !isPlaceholderData &&
    (cashFlow.periods.length === 0 || accepted(cashFlow.baseCurrency))
      ? cashFlow
      : undefined;
  const history = useMemo(
    () => (shown ? cashFlowHistory(shown.periods, today) : undefined),
    [shown, today],
  );
  return {
    history,
    currency: shown?.baseCurrency ?? null,
    isError: !history && isError,
    error,
    refetch,
  };
}
