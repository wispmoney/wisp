import type {ScopedSpendingPace} from '@wisp/contracts';
import {format, parseISO} from 'date-fns';

export type MissingData = {title: string; detail: string};
type Named = {name: string; end: string};
type Known = {firstDate: string | null; lastCoveredDay: string | null; through: string | null};

const fullDay = (date: string) => format(parseISO(date), 'd MMMM yyyy');

export const noPaceData = (pace: ScopedSpendingPace, period: Named) =>
  noData({...pace, through: pace.spending === null ? null : pace.scope.through}, period);

export function noData(
  {firstDate, lastCoveredDay, through}: Known,
  {name: label, end}: Named,
): MissingData | null {
  if (firstDate !== null && end < firstDate)
    return {
      title: `No data for ${label}`,
      detail: `Your data starts on ${fullDay(firstDate)}.`,
    };
  if (through !== null) return null;
  if (lastCoveredDay !== null && lastCoveredDay > end)
    return {title: `No data for ${label}`, detail: "Your data doesn't cover these days."};
  return {
    title: `No data for ${label} yet`,
    detail: lastCoveredDay
      ? `Your data ends on ${fullDay(lastCoveredDay)}.`
      : 'Your spending appears here once your transactions arrive.',
  };
}
