import type {ReportScope, ScopedBankTransactionBreakdown} from '@wisp/contracts';

import type {BarState} from '@/components/charts/period-bar';
import {type DayRange, daysIn, periodAround} from '@/features/banking/utils/report-period';
import {type Calendar, type ShownPeriod, shownPeriod} from '@/features/banking/utils/shown-period';
import {toCents} from '@/utils/cents';
import {datedRangeLabel} from '@/utils/day-labels';
import {formatMonth} from '@/utils/month';

import type {CategoryPeriod} from './category-periods';

const MOST_MONTH_BARS = 24;
const LONGEST_MONTH = 31;

type Months = Pick<ScopedBankTransactionBreakdown, 'periods' | 'scope'>;

export type CategoryBar = {
  key: string;
  tick: string;
  name: string;
  state: BarState | 'no-data';
  cents: number;
  period: ShownPeriod;
};

export type CategoryFigures = {
  from: string;
  total: number;
  average: number | null;
  by: 'month' | 'year';
  bars: CategoryBar[];
  isPartUncounted: boolean;
};

const sumOf = (months: {cents: number}[]) => months.reduce((sum, {cents}) => sum + cents, 0);

type Month = {
  start: string;
  end: string;
  whole: DayRange;
  isKnown: boolean;
  isComplete: boolean;
  cents: number;
};

function monthState(
  {start, end, whole, isKnown, isComplete}: Month,
  {through, missingDays}: ReportScope,
  today: string,
): CategoryBar['state'] {
  if (!isKnown) return 'no-data';
  if (isComplete) return 'complete';
  if (end >= today) return 'so-far';
  if (through === null || end > through) return 'partly-covered';
  const isChosenPart = start !== whole.from || end !== whole.to;
  const hasGap = missingDays.some(({from, to}) => from <= end && start <= to);
  return isChosenPart && !hasGap ? 'complete' : 'partly-covered';
}

function stateTogether(states: CategoryBar['state'][], isRunning: boolean): CategoryBar['state'] {
  const [first] = states;
  if (first && states.every((state) => state === first)) return first;
  return isRunning ? 'so-far' : 'partly-covered';
}

export function mayHaveBars({start, end}: Pick<CategoryPeriod, 'start' | 'end'>) {
  return daysIn({from: start, to: end}) > LONGEST_MONTH;
}

export function categoryFigures(
  {periods, scope}: Months,
  category: string,
  period: CategoryPeriod,
  {today, startDay}: Calendar,
): CategoryFigures {
  const calendar = {today, startDay};
  const firstKnown = periods.findIndex(({total}) => total !== null);
  const months = periods
    .slice(period.opened ? 0 : Math.max(0, firstKnown))
    .filter(({start}) => start <= period.end)
    .map(({start, complete, total, parts, excluded}) => {
      const whole = periodAround('month', start, startDay);
      return {
        start,
        end: whole.to < period.end ? whole.to : period.end,
        isKnown: total !== null,
        whole,
        isComplete: complete,
        cents: toCents(parts.find(({key}) => key === category)?.amount ?? '0'),
        isPartUncounted: excluded.missingBaseAmount > 0,
      };
    });
  const complete = months.filter(({isComplete}) => isComplete);
  const by = months.length > MOST_MONTH_BARS ? 'year' : 'month';
  const groups = new Map<string, {start: string; end: string; inBar: typeof months}>();
  for (const month of months) {
    const {start: key} = shownPeriod({interval: by, period: month.start}, calendar);
    const {start = month.start, inBar = []} = groups.get(key) ?? {};
    groups.set(key, {start, end: month.end, inBar: [...inBar, month]});
  }
  const bars = [...groups].map(([key, {start, end, inBar}]): CategoryBar => {
    const shown = shownPeriod({interval: by, period: key}, calendar);
    const state = stateTogether(
      inBar.map((month) => monthState(month, scope, today)),
      end >= today,
    );
    const isClipped = start !== shown.start || (end !== shown.end && state !== 'so-far');
    return {
      key,
      tick: formatMonth(key.slice(0, 7), by === 'year' ? 'yyyy' : 'MMM'),
      name: isClipped ? datedRangeLabel(start, end, today) : shown.name,
      state,
      cents: sumOf(inBar),
      period: shown,
    };
  });
  return {
    from: months[0]?.start ?? period.start,
    total: sumOf(months),
    average: complete.length < 2 ? null : Math.round(sumOf(complete) / complete.length),
    by,
    bars: mayHaveBars(period) && bars.length > 1 ? bars : [],
    isPartUncounted: months.some((month) => month.isPartUncounted),
  };
}
