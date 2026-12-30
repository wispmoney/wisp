import {usePageState} from '@/features/add-data/use-page-state';
import type {useCurrencyAnswer} from '@/features/reporting-currency/api/use-reporting-currency';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {useLocalDate} from '@/hooks/use-local-date';
import {useNow} from '@/hooks/use-now';

import {useHistoryMonths} from '../api/use-history-months';

export function useTrendsState(currency: ReturnType<typeof useCurrencyAnswer>) {
  const {history, ...read} = useHistoryMonths(useLocalDate());
  const failure = useHeldFailure({...read, data: history});
  const hasMonths = history && history.months.length > 0;
  const now = useNow();
  return usePageState({...currency, now, hasData: hasMonths ?? (failure ? 'failed' : undefined)});
}
