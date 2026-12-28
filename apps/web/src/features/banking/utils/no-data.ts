import type {ScopedSpendingPace} from '@wisp/contracts';
import {format, parseISO} from 'date-fns';

export type MissingData = {title: string; detail: string};
type Named = {name: string; end: string};
export type DataWords = {
  noun: string;
  appears: string;
};
type Options = {words?: DataWords; isAwaited: boolean};
type Known = {firstDate: string | null; lastCoveredDay: string | null; through: string | null};

const fullDay = (date: string) => format(parseISO(date), 'd MMMM yyyy');

export const noPaceData = (pace: ScopedSpendingPace, period: Named, options: Options) =>
  noData({...pace, through: pace.spending === null ? null : pace.scope.through}, period, options);

export function noData(
  {firstDate, lastCoveredDay, through}: Known,
  {name: label, end}: Named,
  {words, isAwaited}: Options,
): MissingData | null {
  if (firstDate !== null && end < firstDate)
    return {
      title: `No ${words?.noun ?? 'data'} for ${label}`,
      detail: `Your data starts on ${fullDay(firstDate)}.`,
    };
  if (through !== null) return null;
  if (!isAwaited && firstDate === null && lastCoveredDay === null)
    return {title: `No data for ${label} yet`, detail: 'There are no transactions yet.'};
  if (words && firstDate === null && lastCoveredDay === null)
    return {
      title: 'No history yet',
      detail: `${words.appears} here once your first transactions arrive.`,
    };
  if (lastCoveredDay !== null && lastCoveredDay > end)
    return {title: `No data for ${label}`, detail: "Your data doesn't cover these days."};
  return {
    title: `No data for ${label} yet`,
    detail: lastCoveredDay
      ? `Your data ends on ${fullDay(lastCoveredDay)}.`
      : 'Your spending appears here once your transactions arrive.',
  };
}
