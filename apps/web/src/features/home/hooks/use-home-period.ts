import {useQuery} from '@tanstack/react-query';

import {spendingQueryOptions} from '@/features/banking/api/use-spending-reading';
import {type ShownPeriod, periodSearch, shownPeriod} from '@/features/banking/utils/shown-period';
import {useLocalDate} from '@/hooks/use-local-date';
import {useMonthStartDay} from '@/hooks/use-month-start-day';
import {type Kept, useShownEntry} from '@/hooks/use-shown-entry';

import type {HomeSearch} from '../utils/home-search';

declare module '@tanstack/react-router' {
  interface HistoryState {
    isPeriodOfDay?: boolean;
  }
}

const NO_PERIOD = {interval: undefined, period: undefined, to: undefined};

export function useHomePeriod(search: HomeSearch) {
  const today = useLocalDate();
  const startDay = useMonthStartDay();
  const {isPeriodOfDay} = useShownEntry();
  const {accounts} = search;
  const {data: usual} = useQuery({
    ...spendingQueryOptions(today, {accounts, period: undefined}),
    enabled: false,
  });
  const calendar = {today, startDay};
  const asked = shownPeriod(search, calendar);
  const isUsual =
    search.period === undefined || (isPeriodOfDay && (usual?.start ?? asked.start) === asked.start);
  const isAsked = !isUsual;
  return {
    calendar,
    asked,
    isAsked,
    scope: {accounts, period: isAsked ? asked.query : undefined},
    keptWith:
      ({query}: ShownPeriod) =>
      (day: string | undefined): Kept =>
        isAsked
          ? {search: {day}}
          : {
              search: {...(day ? periodSearch(query) : NO_PERIOD), day},
              state: {isPeriodOfDay: day ? true : undefined},
            },
  };
}

export type HomePeriod = ReturnType<typeof useHomePeriod>;
