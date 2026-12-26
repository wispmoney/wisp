import type {ScopedPeriodSpending} from '@wisp/contracts';

import {formatDay} from './spending-period';

export function noData(
  {firstDate, lastCoveredDay, through}: ScopedPeriodSpending,
  {name: label, end}: {name: string; end: string},
) {
  if (firstDate !== null && end < firstDate)
    return {
      title: `No data for ${label}`,
      detail: `Your data starts on ${formatDay(firstDate, 'd MMMM yyyy')}.`,
    };
  if (through !== null) return null;
  if (lastCoveredDay !== null && lastCoveredDay > end)
    return {title: `No data for ${label}`, detail: "Your data doesn't cover these days."};
  return {
    title: `No data for ${label} yet`,
    detail: lastCoveredDay
      ? `Your data ends on ${formatDay(lastCoveredDay, 'd MMMM yyyy')}.`
      : 'Your spending appears here once your transactions arrive.',
  };
}
