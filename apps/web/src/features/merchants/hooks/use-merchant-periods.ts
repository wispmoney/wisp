import type {MerchantGroup} from '@wisp/contracts';
import {useState} from 'react';

import {useWide} from '@/components/core/use-wide';
import {useFiguresCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {useLocalDate} from '@/hooks/use-local-date';

import {useGetMerchantPeriods} from '../api/use-get-merchant-periods';
import {hasPeriods} from '../utils/merchant-facts';
import {
  type MerchantInterval,
  PERIODS_SHOWN,
  WEEKS_ON_PHONES,
  periodBars,
  periodTotal,
} from '../utils/merchant-periods';

export function useMerchantPeriods(
  id: string,
  merchant: MerchantGroup | undefined,
  first: MerchantInterval = 'month',
) {
  const [interval, setInterval] = useState(first);
  const [pickedStart, setPickedStart] = useState<string | null>(null);
  const today = useLocalDate();
  const wide = useWide();
  const accepted = useFiguresCurrencyAccepted();
  const isShown = merchant !== undefined && hasPeriods(merchant);
  const query = useGetMerchantPeriods(id, interval, today, isShown);
  const failure = useHeldFailure(query, {scope: interval});
  const count = interval === 'week' && !wide ? WEEKS_ON_PHONES : PERIODS_SHOWN[interval];
  const periods =
    query.data && accepted(query.data.baseCurrency) ? query.data.periods.slice(-count) : undefined;
  const picked = periods?.find(({start}) => start === pickedStart);
  const bars = merchant && periods && periodBars(merchant, periods, interval, today);
  const at = bars?.findIndex(({key}) => key === pickedStart) ?? -1;
  return {
    isShown,
    interval,
    count,
    bars,
    failure,
    isEmpty: periods?.every((period) => period.count === 0) ?? false,
    at: at < 0 ? Math.max(0, (bars?.length ?? 0) - 1) : at,
    picked: merchant && picked && {...periodTotal(merchant, picked), name: bars![at].name},
    pick: (index: number | null) =>
      setPickedStart(index === null ? null : (periods?.[index]?.start ?? null)),
    change: (next: MerchantInterval) => {
      setPickedStart(null);
      setInterval(next);
    },
  };
}

export type MerchantPeriodsRead = ReturnType<typeof useMerchantPeriods>;
