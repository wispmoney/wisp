import {type QueryFunctionContext, queryOptions, useQuery} from '@tanstack/react-query';
import type {ScopedMerchantGroupPeriods} from '@wisp/contracts';

import {merchantQueryKeys} from '@/features/banking/api/merchant-query-keys';
import {readScoped} from '@/features/banking/api/report-scope';
import type {Calendar} from '@/features/banking/utils/shown-period';

import {type MerchantInterval, periodsWindow} from '../utils/merchant-periods';

const EVERY_ACCOUNT = {accounts: undefined, period: undefined};

function merchantPeriodsQueryOptions(id: string, interval: MerchantInterval, calendar: Calendar) {
  const {from, to} = periodsWindow(interval, calendar);
  return queryOptions({
    queryKey: merchantQueryKeys.periods(id, interval, from, to),
    queryFn: ({client}: QueryFunctionContext) =>
      readScoped<ScopedMerchantGroupPeriods>(
        client,
        `/merchants/${encodeURIComponent(id)}/periods`,
        to,
        EVERY_ACCOUNT,
        {interval, from, to},
      ),
    select: (data) => {
      const first = data.periods.findIndex((period) => period.spent !== null);
      return {...data, periods: first < 0 ? [] : data.periods.slice(first)};
    },
    placeholderData: (previous?: ScopedMerchantGroupPeriods) =>
      previous?.interval === interval ? previous : undefined,
    refetchOnReconnect: 'always',
  });
}

export const useGetMerchantPeriods = (
  id: string,
  interval: MerchantInterval,
  calendar: Calendar,
  enabled = true,
) => useQuery({...merchantPeriodsQueryOptions(id, interval, calendar), enabled});
