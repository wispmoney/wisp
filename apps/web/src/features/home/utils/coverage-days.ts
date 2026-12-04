import type {DataCoverage} from '@wisp/contracts';
import {addDays, format} from 'date-fns';

import {parseCalendarDate} from '@/features/dashboard/utils/drill-links';

export type CoverageState = 'all' | 'some' | 'none';

export type CoverageDay = {date: string; state: CoverageState};

function coverageState(covering: number, total: number): CoverageState {
  if (covering === 0) return 'none';
  if (covering === total) return 'all';
  return 'some';
}

export function coverageDays({from, to, accounts}: DataCoverage): CoverageDay[] {
  const days: CoverageDay[] = [];
  for (let day = parseCalendarDate(from); ; day = addDays(day, 1)) {
    const date = format(day, 'yyyy-MM-dd');
    if (date > to) break;
    const covering = accounts.filter((account) =>
      account.ranges.some((range) => range.from <= date && date <= range.to),
    ).length;
    days.push({date, state: coverageState(covering, accounts.length)});
  }
  return days;
}
