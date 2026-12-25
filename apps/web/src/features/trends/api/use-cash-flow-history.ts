import {useMemo} from 'react';

import {useStartData} from '@/features/add-data/use-start-data';
import {useGetBankTransactionCashFlow} from '@/features/banking/api/use-get-bank-transaction-cash-flow';
import {useSettledCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';
import {historyFrom} from '@/utils/history';

import {cashFlowHistory} from '../utils/cash-flow-months';

export function useCashFlowHistory(today: string) {
  const {cashFlow, isPlaceholderData, isError, error, refetch} = useGetBankTransactionCashFlow(
    'month',
    historyFrom(today),
    today,
    today,
  );
  const accepted = useSettledCurrencyAccepted();
  const {isHeld} = useStartData();
  const shown =
    cashFlow &&
    !isPlaceholderData &&
    !isHeld &&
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
