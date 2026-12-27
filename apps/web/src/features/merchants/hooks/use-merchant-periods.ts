import type {MerchantGroup} from '@wisp/contracts';
import {useState} from 'react';

import {useWide} from '@/components/core/use-wide';
import {useFiguresCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {useLocalDate} from '@/hooks/use-local-date';
import {useMonthStartDay} from '@/hooks/use-month-start-day';

import {useGetMerchantPeriods} from '../api/use-get-merchant-periods';
import {hasPeriods} from '../utils/merchant-facts';
import {
  type MerchantInterval,
  periodBars,
  periodTotal,
  periodsShown,
} from '../utils/merchant-periods';

export function useMerchantPeriods(
  id: string,
  merchant: MerchantGroup | undefined,
  first: {interval: MerchantInterval; picked: string | null} = {interval: 'month', picked: null},
) {
  const [interval, setInterval] = useState(first.interval);
  const [pickedStart, setPickedStart] = useState(first.picked);
  const [pointed, setPointed] = useState<number | null>(null);
  const calendar = {today: useLocalDate(), startDay: useMonthStartDay()};
  const wide = useWide();
  const accepted = useFiguresCurrencyAccepted();
  const isShown = merchant !== undefined && hasPeriods(merchant);
  const query = useGetMerchantPeriods(id, interval, calendar, isShown);
  const failure = useHeldFailure(query, {scope: interval});
  const count = periodsShown(interval, wide);
  const periods =
    query.data && accepted(query.data.baseCurrency) ? query.data.periods.slice(-count) : undefined;
  const picked = periods?.find(({start}) => start === pickedStart);
  const bars = merchant && periods && periodBars(merchant, periods, interval, calendar);
  const read = pointed === null ? picked : periods?.[pointed];
  const at = bars?.findIndex(({key}) => key === pickedStart) ?? -1;
  return {
    isShown,
    interval,
    count,
    pickedStart,
    bars,
    failure,
    isEmpty: periods?.every((period) => period.count === 0) ?? false,
    at: at < 0 ? Math.max(0, (bars?.length ?? 0) - 1) : at,
    isPicked: picked !== undefined,
    read: merchant &&
      read && {...periodTotal(merchant, read), name: bars![periods!.indexOf(read)].name},
    point: setPointed,
    pick: (index: number | null) =>
      setPickedStart(index === null ? null : (periods?.[index]?.start ?? null)),
    change: (next: MerchantInterval) => {
      setPickedStart(null);
      setInterval(next);
    },
  };
}

export type MerchantPeriodsRead = ReturnType<typeof useMerchantPeriods>;
