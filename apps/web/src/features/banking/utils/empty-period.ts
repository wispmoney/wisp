import {format, parseISO} from 'date-fns';

import type {EmptyWords} from '@/components/core/empty-text';

import {type Calendar, type ShownPeriod, shownPeriod} from './shown-period';

export type EmptyPeriod = {title: string; detail: string; goTo?: ShownPeriod};
type Known = {firstDate: string | null; lastCoveredDay: string | null; isKnown: boolean};
type Options = {isAwaited: boolean; appears?: string};

const fullDay = (date: string) => format(parseISO(date), 'd MMMM yyyy');

export function emptyPeriod(
  {firstDate, lastCoveredDay, isKnown}: Known,
  {start, end, interval}: Pick<ShownPeriod, 'start' | 'end' | 'interval'>,
  calendar: Calendar,
  {isAwaited, appears = 'Your spending appears'}: Options,
): EmptyPeriod | null {
  const around = (day: string) =>
    shownPeriod({interval: interval === 'custom' ? 'month' : interval, period: day}, calendar);
  if (isKnown) return null;
  if (firstDate !== null && end < firstDate)
    return {
      title: 'No data this far back',
      detail: `Your data starts on ${fullDay(firstDate)}.`,
      goTo: around(firstDate),
    };
  if (firstDate !== null && lastCoveredDay === null)
    return {
      title: 'No data yet',
      detail: `${appears} here once all your transactions have arrived.`,
    };
  if (lastCoveredDay === null)
    return isAwaited
      ? {title: 'No data yet', detail: `${appears} here once your transactions arrive.`}
      : {
          title: 'No transactions yet',
          detail: 'They appear here once an account has some.',
        };
  if (lastCoveredDay > end)
    return {
      title: 'These days are missing',
      detail: 'Your bank or files gave Wisp no data for them.',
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

export const wordsOf = (
  {title, detail, goTo}: EmptyPeriod,
  stepTo: (period: ShownPeriod) => EmptyWords['step'],
): EmptyWords => ({title, detail, step: goTo && stepTo(goTo)});
