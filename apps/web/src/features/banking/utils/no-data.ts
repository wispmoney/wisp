import {format, parseISO} from 'date-fns';

type Known = {firstDate: string | null; lastCoveredDay: string | null; through: string | null};

const fullDay = (date: string) => format(parseISO(date), 'd MMMM yyyy');

export function noData(
  {firstDate, lastCoveredDay, through}: Known,
  {name: label, end}: {name: string; end: string},
) {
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
