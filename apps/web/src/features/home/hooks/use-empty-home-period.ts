import type {ScopedSpendingPace} from '@wisp/contracts';
import {useState} from 'react';

import {type EmptyPeriod, emptyPeriod} from '@/features/banking/utils/empty-period';
import type {Arrival} from '@/features/banking/utils/first-fetch';
import type {Calendar, ShownPeriod} from '@/features/banking/utils/shown-period';

type Read = {
  pace: ScopedSpendingPace | undefined;
  period: ShownPeriod;
  isAsked: boolean;
  accounts: string[] | undefined;
  arrival: Arrival;
  hasFailed: boolean;
  isOff: boolean;
};

export function useEmptyHomePeriod(
  {pace, period, isAsked, accounts, arrival, hasFailed, isOff}: Read,
  calendar: Calendar,
): EmptyPeriod | null {
  const key = JSON.stringify(accounts ?? null);
  const [covered, setCovered] = useState({key: '', first: '', last: ''});
  const {firstDate: first, lastCoveredDay: last} = pace ?? {};
  if (first && last && (covered.key !== key || covered.first !== first || covered.last !== last))
    setCovered({key, first, last});
  if (isOff) return null;
  if (pace)
    return emptyPeriod({...pace, isKnown: pace.spending !== null}, period, calendar, {arrival});
  const isOutside = period.start > covered.last || period.end < covered.first;
  if (hasFailed || !isAsked || covered.key !== key || !isOutside) return null;
  return emptyPeriod(
    {firstDate: covered.first, lastCoveredDay: covered.last, isKnown: false},
    period,
    calendar,
    {arrival},
  );
}
