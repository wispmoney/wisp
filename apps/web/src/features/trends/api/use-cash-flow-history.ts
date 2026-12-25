import {useMemo} from 'react';

import {useGetBankTransactionCashFlow} from '@/features/banking/api/use-get-bank-transaction-cash-flow';
import {historyFrom} from '@/utils/history';

import {cashFlowHistory} from '../utils/cash-flow-months';
import {useFiguresAccepted} from './use-figures-accepted';

export function useCashFlowHistory(today: string) {
  const {cashFlow, isPlaceholderData, isError, error, refetch} = useGetBankTransactionCashFlow(
    'month',
    historyFrom(today),
    today,
    today,
  );
  const accepted = useFiguresAccepted();
  const shown =
    cashFlow &&
    !isPlaceholderData &&
    accepted({
      hasData: cashFlow.periods.some(({spending}) => spending !== null),
      currency: cashFlow.baseCurrency,
      hasAmounts: cashFlow.periods.length > 0,
    })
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
