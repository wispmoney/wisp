import type {CashFlowInterval} from '@wisp/contracts';

import {daysAfter} from '@/utils/day-labels';

import {type DayRange, neighbour, periodAround} from './report-period';
import type {Calendar} from './shown-period';

export type DateFilterPreset = {
  label: string;
  getRange: (calendar: Calendar) => DayRange;
};

const current =
  (interval: CashFlowInterval) =>
  ({today, startDay}: Calendar): DayRange => ({
    from: periodAround(interval, today, startDay).from,
    to: today,
  });

const previous =
  (interval: CashFlowInterval) =>
  ({today, startDay}: Calendar) =>
    neighbour(interval, periodAround(interval, today, startDay), -1, startDay);

const lastDays =
  (days: number) =>
  ({today}: Calendar): DayRange => ({from: daysAfter(today, 1 - days), to: today});

export const DATE_FILTER_PRESETS: DateFilterPreset[] = [
  {label: 'This week', getRange: current('week')},
  {label: 'Last week', getRange: previous('week')},
  {label: 'This month', getRange: current('month')},
  {label: 'Last month', getRange: previous('month')},
  {label: 'Last 30 days', getRange: lastDays(30)},
  {label: 'This year', getRange: current('year')},
  {label: 'Last year', getRange: previous('year')},
  {label: 'Last 365 days', getRange: lastDays(365)},
];

export const coversSameDays = (range: Partial<DayRange> | undefined, candidate: DayRange) =>
  range?.from === candidate.from && range.to === candidate.to;

export const findDateFilterPreset = (range: Partial<DayRange> | undefined, calendar: Calendar) =>
  DATE_FILTER_PRESETS.find((candidate) => coversSameDays(range, candidate.getRange(calendar)));

export const DATE_FILTER_HISTORY_YEARS = 10;
