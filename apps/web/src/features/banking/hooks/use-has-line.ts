import type {ScopedBankBalanceTrend} from '@wisp/contracts';

import {useLocalDate} from '@/hooks/use-local-date';
import {useMonthStartDay} from '@/hooks/use-month-start-day';

import {useGetBankBalanceTrend} from '../api/use-get-bank-balance-trend';
import {trendWindow} from '../utils/balance-range';

type Asked = {
  isAsked: boolean;
  onlyAccount?: string;
  hasLineIn: (all: ScopedBankBalanceTrend) => boolean;
};

export function useHasLine({isAsked, onlyAccount, hasLineIn}: Asked) {
  const today = useLocalDate();
  const {interval, from} = trendWindow('all', today, useMonthStartDay());
  const {data, isLoading} = useGetBankBalanceTrend(interval, from, today, today, {
    enabled: isAsked,
    onlyAccount,
  });
  if (!isAsked) return true;
  if (isLoading) return undefined;
  return !data || hasLineIn(data);
}
