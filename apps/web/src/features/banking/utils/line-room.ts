import {datedRangeLabel, dayLabel} from '@/utils/day-labels';
import {centsMoney} from '@/utils/money';

import type {LineRoom, LongestLink} from '../components/day-line';
import {type ReadingDay, sampleDay} from './reading-days';
import type {Calendar} from './shown-period';
import {ROOM_CENTS} from './spending-days';

export const POINT_TABLES = {
  day: 'Day by day',
  week: 'Week by week',
  month: 'Month by month',
} as const;

export const LONGEST_DAY: LongestLink[] = [{day: sampleDay('2025-09-28', {only: ROOM_CENTS})}];
const LONGEST_WEEK = sampleDay('2025-01-03', {from: '2024-12-28'});
const LONGEST_MONTH_OVER_TWO = sampleDay('2025-01-27', {from: '2024-12-28', isRunning: true});
const longestMonths = ({today, startDay}: Calendar) => {
  const year = today.slice(0, 4);
  return startDay > 1
    ? [LONGEST_MONTH_OVER_TWO]
    : [
        sampleDay('2025-09-28', {from: '2025-09-20'}),
        sampleDay(`${year}-09-28`, {from: `${year}-09-20`, isRunning: true}),
      ];
};

export const transactionsIn =
  (today: string) =>
  ({from, date, isRunning}: ReadingDay) => {
    const span = from ? datedRangeLabel(from, date, today) : dayLabel(date);
    return `Transactions, ${span}${isRunning ? ' so far' : ''}`;
  };

function roomOf(spans: ReadingDay[], {today}: Calendar) {
  const only = transactionsIn(today);
  return spans.map((day) => ({day, only}));
}

// apps/web/docs/frontend-conventions.md, "Balance readings": the link under a line keeps the room of the longest one.
export const balancesLineRoom = (calendar: Calendar): LineRoom => ({
  longest: roomOf(longestMonths(calendar), calendar),
  tableTitles: [POINT_TABLES.day, POINT_TABLES.month],
});

export const reportLineRoom = (calendar: Calendar): LineRoom => ({
  longest: [...LONGEST_DAY, ...roomOf([LONGEST_WEEK, ...longestMonths(calendar)], calendar)],
  tableTitles: Object.values(POINT_TABLES),
});

export function onlyDay({day, only}: LongestLink, currency: string) {
  if (only || day.only === null) return only?.(day) ?? '';
  return `On ${dayLabel(day.date)}: ${centsMoney(day.only, currency)}`;
}
