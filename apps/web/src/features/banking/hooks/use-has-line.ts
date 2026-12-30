import type {ScopedBankBalanceTrend} from '@wisp/contracts';

import {useLocalDate} from '@/hooks/use-local-date';
import {useMonthStartDay} from '@/hooks/use-month-start-day';

import {useGetBankBalanceTrend} from '../api/use-get-bank-balance-trend';
import {type BalanceRange, trendWindow} from '../utils/balance-range';

type Counted = {onlyAccount?: string; accounts?: string[]};

type Asked = Counted & {
  isAsked: boolean;
  hasLineIn: (trend: ScopedBankBalanceTrend) => boolean;
};

export function useWholeHistory({isAsked, ...counted}: Counted & {isAsked: boolean}) {
  const today = useLocalDate();
  const startDay = useMonthStartDay();
  const windowOf = (range: BalanceRange) => trendWindow(range, today, startDay);
  const [months, days] = [windowOf('all'), windowOf('3m')];
  const options = {enabled: isAsked, ...counted};
  return {
    byMonth: useGetBankBalanceTrend(months.interval, months.from, today, today, options),
    byDay: useGetBankBalanceTrend(days.interval, days.from, today, today, options),
  };
}

export function useHasLine({hasLineIn, ...asked}: Asked) {
  const {byMonth, byDay} = useWholeHistory(asked);
  const reads = [byMonth, byDay];
  if (!asked.isAsked || reads.some(({data}) => data && hasLineIn(data))) return true;
  if (reads.some(({isLoading}) => isLoading)) return undefined;
  return reads.some(({data}) => !data);
}
