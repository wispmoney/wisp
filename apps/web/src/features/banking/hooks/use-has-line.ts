import type {ScopedBankBalanceTrend} from '@wisp/contracts';

import {useLocalDate} from '@/hooks/use-local-date';
import {useMonthStartDay} from '@/hooks/use-month-start-day';

import {useGetBankBalanceTrend} from '../api/use-get-bank-balance-trend';
import {type BalanceRange, trendWindow} from '../utils/balance-range';

type Asked = {
  isAsked: boolean;
  onlyAccount?: string;
  accounts?: string[];
  hasLineIn: (trend: ScopedBankBalanceTrend) => boolean;
};

export function useHasLine({isAsked, hasLineIn, ...counted}: Asked) {
  const today = useLocalDate();
  const startDay = useMonthStartDay();
  const windowOf = (range: BalanceRange) => trendWindow(range, today, startDay);
  const [months, days] = [windowOf('all'), windowOf('3m')];
  const options = {enabled: isAsked, ...counted};
  const byMonth = useGetBankBalanceTrend(months.interval, months.from, today, today, options);
  const byDay = useGetBankBalanceTrend(days.interval, days.from, today, today, options);
  const reads = [byMonth, byDay];
  if (!isAsked || reads.some(({data}) => data && hasLineIn(data))) return true;
  if (reads.some(({isLoading}) => isLoading)) return undefined;
  return reads.some(({data}) => !data);
}
