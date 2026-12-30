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

export type MerchantPlace = {
  listed: number;
  interval: MerchantInterval;
  picked: string | null;
  table: MerchantInterval | undefined;
};

declare module '@/hooks/use-shown-entry' {
  interface LeftDetails {
    merchant?: MerchantPlace;
  }
}

const hasTransactions = (periods: ScopedMerchantGroupPeriod[]) =>
  periods.some(({count}) => count > 0);

export function useMerchantPeriods(
  id: string,
  merchant: MerchantGroup | undefined,
  returned: MerchantPlace | undefined,
) {
  const [chosen, setChosen] = useState(returned?.interval);
  const [pickedStart, setPickedStart] = useState(returned?.picked ?? null);
  const [pointed, setPointed] = useState<number | null>(null);
  const calendar = useCalendar();
  const wide = useWide();
  const accepted = useFiguresCurrencyAccepted();
  const newest = merchant && openingInterval(merchant, calendar);
  const mayHave = merchant !== undefined && newest !== undefined && hasPeriods(merchant);
  const asksMonths = mayHave && newest === 'month';
  const months = useGetMerchantPeriods(id, 'month', calendar, asksMonths).data?.periods;
  const hasNoMonths = newest === 'year' || (months !== undefined && !hasTransactions(months));
  const years = useGetMerchantPeriods(id, 'year', calendar, mayHave && hasNoMonths).data?.periods;
  const hasNoYears = years !== undefined && !hasTransactions(years);
  const isShown = mayHave && !(hasNoMonths && hasNoYears);
  const interval = chosen ?? (hasNoMonths ? 'year' : 'month');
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
    isEmpty: periods !== undefined && !hasTransactions(periods),
    hasNoneAtAll: Boolean(
      merchant?.lastDate && periods?.[0] && merchant.lastDate < periods[0].start,
    ),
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
