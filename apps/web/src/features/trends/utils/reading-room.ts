import {LONGEST_DAY, type LineRoom} from '@/features/banking/components/reading-line';
import {type ReadingDay, sampleDay} from '@/features/banking/utils/reading-days';
import {datedRangeLabel, dayLabel} from '@/utils/day-labels';

export const TABLES = {day: 'Day by day', week: 'Week by week', month: 'Month by month'} as const;

const LONGEST_SPANS = [
  sampleDay('2025-09-28'),
  sampleDay('2025-01-03', {from: '2024-12-28'}),
  sampleDay('2025-09-28', {from: '2025-09-20'}),
];

export const transactionsIn =
  (today: string) =>
  ({from, date}: ReadingDay) =>
    `Transactions, ${from && from !== date ? datedRangeLabel(from, date, today) : dayLabel(date)}`;

export const readingRoom = (today: string): LineRoom => ({
  longest: [...LONGEST_DAY, ...LONGEST_SPANS.map((day) => ({day, only: transactionsIn(today)}))],
  tableTitles: Object.values(TABLES),
});
