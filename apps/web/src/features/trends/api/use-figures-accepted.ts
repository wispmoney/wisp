import {useIsFetching} from '@tanstack/react-query';

import {useStartData} from '@/features/add-data/use-start-data';
import {dashboardQueryKeys} from '@/features/banking/api/aggregate-query-keys';
import {useSettledCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';
import {useLocalDate} from '@/hooks/use-local-date';
import {historyFrom} from '@/utils/history';

type Answer = {hasData: boolean; currency: string | null; hasAmounts?: boolean};

export function useFiguresAccepted() {
  const {mayBeEmpty} = useStartData();
  const today = useLocalDate();
  const isHistoryUnread =
    useIsFetching({
      queryKey: dashboardQueryKeys.cashFlow('month', historyFrom(today), today, today),
      predicate: ({state}) => state.data === undefined && state.errorUpdateCount === 0,
    }) > 0;
  const accepted = useSettledCurrencyAccepted();
  return ({hasData, currency, hasAmounts = true}: Answer) =>
    (hasData || !(mayBeEmpty || isHistoryUnread)) && (!hasAmounts || accepted(currency));
}
