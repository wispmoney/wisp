import type {MerchantGroup, ScopedMerchantGroupPeriod} from '@wisp/contracts';
import {useState} from 'react';

import {useWide} from '@/components/core/use-wide';
import {useCalendar} from '@/features/banking/hooks/use-calendar';
import {useFiguresCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';
import {useHeldFailure} from '@/hooks/use-held-failure';

import {useGetMerchantPeriods} from '../api/use-get-merchant-periods';
import {hasPeriods} from '../utils/merchant-facts';
import {
  type MerchantInterval,
  openingInterval,
  periodBars,
  periodTotal,
  periodsShown,
} from '../utils/merchant-periods';

const hasTransactions = (periods: ScopedMerchantGroupPeriod[]) =>
  periods.some(({count}) => count > 0);

export function useMerchantPeriods(
  id: string,
  merchant: MerchantGroup | undefined,
  returned: {interval: MerchantInterval; picked: string | null} | undefined,
) {
  const [chosen, setChosen] = useState(returned?.interval);
  const [pickedStart, setPickedStart] = useState(returned?.picked ?? null);
  const [pointed, setPointed] = useState<number | null>(null);
  const calendar = useCalendar();
  const wide = useWide();
  const accepted = useFiguresCurrencyAccepted();
  const newest = merchant && openingInterval(merchant, calendar);
  const isShown = merchant !== undefined && newest !== undefined && hasPeriods(merchant);
  const isAsking = isShown && chosen === undefined && newest === 'month';
  const months = useGetMerchantPeriods(id, 'month', calendar, isAsking).data?.periods;
  const opening = isAsking && months && !hasTransactions(months) ? 'year' : newest;
  const interval = chosen ?? opening ?? 'month';
  const query = useGetMerchantPeriods(id, interval, calendar, isShown);
  const failure = useHeldFailure(query, {scope: interval});
  const count = periodsShown(interval, wide);
  const periods =
    query.data && accepted(query.data.baseCurrency) ? query.data.periods.slice(-count) : undefined;
  const picked = periods?.find(({start}) => start === pickedStart);
  const bars = merchant && periods && periodBars(merchant, periods, interval, calendar);
  const read = pointed === null ? picked : periods?.[pointed];
  const name = bars?.find(({key}) => key === read?.start)?.name;
  const at = bars?.findIndex(({key}) => key === pickedStart) ?? -1;
  return {
    isShown,
    interval,
    count,
    pickedStart,
    bars,
    failure,
    hasNoPeriods: periods?.length === 0,
    isEmpty: periods !== undefined && !hasTransactions(periods),
    lastBefore:
      merchant?.lastDate && periods?.[0] && merchant.lastDate < periods[0].start
        ? merchant.lastDate
        : undefined,
    at: at < 0 ? Math.max(0, (bars?.length ?? 0) - 1) : at,
    isPicked: picked !== undefined,
    read: merchant && read && {...periodTotal(merchant, read), name},
    point: setPointed,
    pick: (index: number | null) =>
      setPickedStart(index === null ? null : (periods?.[index]?.start ?? null)),
    change: (next: MerchantInterval) => {
      setPickedStart(null);
      setChosen(next);
    },
  };
}

export type MerchantPeriodsRead = ReturnType<typeof useMerchantPeriods>;
