import {format, parseISO} from 'date-fns';

import type {EmptyWords, LongestEmpty} from '@/components/core/empty-text';

import type {Arrival} from './first-fetch';
import {
  type Calendar,
  LONGEST_RANGE_IN_A_YEAR,
  type ShownPeriod,
  shownPeriod,
} from './shown-period';

export type EmptyPeriod = {
  title: string;
  detail: string;
  goTo?: ShownPeriod;
  isAllHidden?: boolean;
};
type Known = {firstDate: string | null; lastCoveredDay: string | null; isKnown: boolean};
type Options = {arrival: Arrival; appears?: string};

export const ALL_HIDDEN = {
  title: 'All your accounts are hidden',
  detail: 'Show one to see its figures here.',
};

const TOO_EARLY = 'No data this far back';
const startsOn = (day: string) => `Your data starts on ${day}.`;
const MISSING = {
  title: 'These days are missing',
  detail: 'Your bank or files gave Wisp no data for them.',
};

export const LONGEST_EMPTY: LongestEmpty[] = [
  {...MISSING, step: `Show ${LONGEST_RANGE_IN_A_YEAR} 2026`},
  {
    title: TOO_EARLY,
    detail: startsOn('28 September 2026'),
    step: `Show ${LONGEST_RANGE_IN_A_YEAR} 2026`,
  },
];

const fullDay = (date: string) => format(parseISO(date), 'd MMMM yyyy');

export function emptyPeriod(
  {firstDate, lastCoveredDay, isKnown}: Known,
  {start, end, interval}: Pick<ShownPeriod, 'start' | 'end' | 'interval'>,
  calendar: Calendar,
  {arrival, appears = 'Your spending appears'}: Options,
): EmptyPeriod | null {
  const around = (day: string) =>
    shownPeriod({interval: interval === 'custom' ? 'month' : interval, period: day}, calendar);
  if (isKnown) return null;
  if (arrival === 'all-hidden') return {...ALL_HIDDEN, isAllHidden: true};
  if (firstDate !== null && end < firstDate)
    return {
      title: TOO_EARLY,
      detail: startsOn(fullDay(firstDate)),
      goTo: around(firstDate),
    };
  if (firstDate !== null && lastCoveredDay === null)
    return {
      title: 'No data yet',
      detail: `${appears} here once all your transactions have arrived.`,
    };
  if (lastCoveredDay === null)
    return arrival === 'awaited'
      ? {title: 'No data yet', detail: `${appears} here once your transactions arrive.`}
      : {
          title: 'No transactions yet',
          detail: 'They appear here once an account has some.',
        };
  if (lastCoveredDay > end)
    return {
      ...MISSING,
      goTo: around(lastCoveredDay),
    };
  return {
    title: 'No data yet',
    detail: `Your data ends on ${fullDay(lastCoveredDay)}.`,
    ...(lastCoveredDay < start && {goTo: around(lastCoveredDay)}),
  };
}

export const noBalanceIn = ({isRunning}: Pick<ShownPeriod, 'isRunning'>): EmptyWords =>
  isRunning
    ? {title: 'No balance yet', detail: 'It appears once your bank or a file gives one.'}
    : {
        title: 'No balance for these days',
        detail: 'Your bank or files gave Wisp none for them.',
      };
